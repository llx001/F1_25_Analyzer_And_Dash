// Lap history: lap times for every car plus a full telemetry trace per completed lap.
// The session being recorded lives in memory (`meta`) and is written to SQLite (see repo.ts) about once
// a second, so it survives server restarts (tsx watch reloads) and is also what the stored-session API reads.
import {
  TRACE_CHANNELS, TRACE_VERSION, type CarLaps, type LapRecord, type LapTrace, type Participant, type SessionExport,
  type SessionFilter, type SessionInfo, type SessionListItem, type SessionMeta, type TraceChannel,
} from '../shared/types.ts';
import { BIN_M, binCount } from '../shared/constants.ts';
import type { HistoryLap } from './parser.ts';
import * as repo from './repo.ts';

const MIN_COVERAGE = 0.8; // fraction of bins needed to keep a lap trace

export type CarFrame = Record<TraceChannel, number> & { lapNum: number; lapDistance: number };

interface Buf { lapNum: number; ch: Record<TraceChannel, Float32Array>; filled: Uint8Array; count: number; }

const newBuf = (n: number, lapNum: number): Buf => ({
  lapNum,
  ch: Object.fromEntries(TRACE_CHANNELS.map((c) => [c, new Float32Array(n).fill(NaN)])) as Buf['ch'],
  filled: new Uint8Array(n),
  count: 0,
});

const ROUND: Record<TraceChannel, number> = {
  speed: 1, throttle: 10, brake: 10, gear: 1, rpm: 1, steer: 10, time: 1, x: 10, z: 10, // throttle/brake/steer are %
  gLat: 100, gLong: 100, drs: 1, ers: 10, invalid: 1,
};

const validUid = repo.validUid;

/** After the game's Session Ended event, SessionHistory packets still carry the final lap times. */
const END_GRACE_MS = 3000;

export class History {
  /** The current session. Once it has `endedAt` it is closed: kept for the dashboard, but nothing more is recorded. */
  meta: SessionMeta | null = null;
  private n = 0;
  private bufs: (Buf | null)[] = [];
  private dirty = false;
  private changed = false;
  /** Laps changed since the last write, as lapKey(car, lap). */
  private dirtyLaps = new Set<string>();
  /** Laps the user deleted from the live session: the game keeps sending them, they must not come back. */
  private removedLaps = new Set<string>();
  private pendingTraces: { row: repo.TraceRow; player: boolean }[] = [];
  private outlineDone = false;
  private endTimer: NodeJS.Timeout | null = null;
  /** A deleted session's uid: the game keeps sending packets for it, which must not bring it back. */
  private removedUid = '';

  constructor(
    private onChange: (meta: SessionMeta | null) => void,
    private onListChange: () => void,
  ) {
    repo.init();
    setInterval(() => this.flush(), 1000).unref();
  }

  /** Recording: there is a session and it has not been closed. */
  get active() { return !!this.meta && !this.meta.endedAt; }

  /** Called whenever a Session packet arrives. Loads an existing session from the database after a restart. */
  begin(uid: string, s: SessionInfo) {
    if (!s.trackLength || !validUid(uid) || this.meta?.uid === uid || this.removedUid === uid) return;
    this.close(); // the game moved on to another session
    this.flush();
    this.meta = repo.loadMeta(uid) ?? {
      uid, trackId: s.trackId, trackLength: s.trackLength, sessionType: s.sessionType, weather: s.weather,
      startedAt: Date.now(), updatedAt: Date.now(), cars: [],
    };
    this.n = binCount(this.meta.trackLength);
    this.bufs = [];
    this.dirtyLaps.clear(); this.removedLaps.clear(); this.pendingTraces = [];
    this.changed = true;
    // The game reports the real track length: it wins over the seed. Unknown circuits get a row.
    repo.ensureTrack(s.trackId);
    repo.recordTrackField(s.trackId, 'length_m', s.trackLength, false);
    this.outlineDone = repo.hasOutline(s.trackId);
    this.onListChange();
    console.log(`[history] session ${uid} (${this.meta.cars.reduce((a, c) => a + c.laps.length, 0)} laps stored${this.meta.endedAt ? ', already ended' : ''})`);
  }

  /**
   * Game sent Session Ended: close shortly, once the final SessionHistory packets are in.
   * Does nothing if the session was already closed in the meantime.
   */
  endSoon() {
    if (!this.active || this.endTimer) return;
    const uid = this.meta!.uid;
    this.endTimer = setTimeout(() => { this.endTimer = null; if (this.meta?.uid === uid) this.close(); }, END_GRACE_MS);
    this.endTimer.unref();
  }

  /**
   * Close the current session: stop recording and mark it ended. A session without a single lap is
   * discarded instead, since there is nothing to look at. Returns false if nothing was open.
   */
  close(at = Date.now()): boolean {
    if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
    if (!this.meta || this.meta.endedAt) return false;
    const uid = this.meta.uid;
    if (!this.meta.cars.some((c) => c.laps.length)) {
      console.log(`[history] session ${uid} ended with no laps, discarding it`);
      return this.remove(uid);
    }
    this.meta.endedAt = at;
    this.bufs = [];
    this.dirty = this.changed = true;
    this.flush();
    this.onListChange();
    console.log(`[history] session ${uid} ended`);
    return true;
  }

  /** Delete a stored session and all its traces. The session being recorded can be deleted too. */
  remove(uid: string): boolean {
    if (!validUid(uid)) return false;
    const current = this.meta?.uid === uid; // may not be stored yet
    if (!current && !repo.sessionExists(uid)) return false;
    if (current) {
      if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
      // Drop it from memory first, so the periodic flush can't write it back.
      this.meta = null;
      this.bufs = [];
      this.dirty = this.changed = false;
      this.dirtyLaps.clear(); this.pendingTraces = [];
      this.removedUid = uid;
      this.onChange(null);
    }
    repo.deleteSession(uid);
    this.onListChange();
    console.log(`[history] session ${uid} deleted`);
    return true;
  }

  private car(idx: number): CarLaps {
    const cars = this.meta!.cars;
    let c = cars.find((x) => x.idx === idx);
    if (!c) {
      c = { idx, name: `Car ${idx + 1}`, teamId: 255, isPlayer: false, laps: [], bestLap: 0 };
      cars.push(c);
      cars.sort((a, b) => a.idx - b.idx);
    }
    return c;
  }

  setParticipants(list: Participant[], playerIdx: number) {
    if (!this.meta || !this.active) return;
    if (this.meta.playerCar !== playerIdx) { this.meta.playerCar = playerIdx; this.dirty = this.changed = true; }
    for (const c of this.meta.cars) {
      const p = list[c.idx];
      const name = p?.name || c.name;
      const teamId = p?.teamId ?? c.teamId;
      const raceNumber = p?.raceNumber ?? c.raceNumber;
      const isPlayer = c.idx === playerIdx;
      if (name !== c.name || teamId !== c.teamId || isPlayer !== c.isPlayer || raceNumber !== c.raceNumber) {
        Object.assign(c, { name, teamId, isPlayer, raceNumber });
        this.dirty = this.changed = true;
      }
    }
  }

  /** The player crossed into sector 2 or 3 at this lap distance: the track database records it once. */
  sectorStart(sector: 2 | 3, dist: number) {
    if (!this.active || dist <= 0) return;
    const col = sector === 2 ? 'sector2_m' : 'sector3_m';
    if (repo.recordTrackField(this.meta!.trackId, col, Math.round(dist * 10) / 10, true)) {
      console.log(`[tracks] ${col} of track ${this.meta!.trackId} recorded: ${dist.toFixed(1)} m`);
    }
  }

  /** One telemetry sample for a car (called at the game's send rate). */
  sample(idx: number, f: CarFrame) {
    if (!this.active || f.lapDistance < 0) return;
    let b = this.bufs[idx];
    if (!b || b.lapNum !== f.lapNum) b = this.bufs[idx] = newBuf(this.n, f.lapNum);
    const i = Math.floor(f.lapDistance / BIN_M);
    if (i >= this.n) return;
    if (!b.filled[i]) { b.filled[i] = 1; b.count++; }
    for (const c of TRACE_CHANNELS) b.ch[c][i] = f[c];
  }

  /** A car crossed the line. rec comes from LapData (session history packets refine it later). */
  lapCompleted(
    idx: number, rec: Omit<LapRecord, 'hasTrace'>, name: string, teamId: number, isPlayer: boolean,
  ) {
    if (!this.active || this.removedLaps.has(repo.lapKey(idx, rec.lap))) return;
    const b = this.bufs[idx];
    const hasTrace = !!b && b.lapNum === rec.lap && b.count / this.n >= MIN_COVERAGE && rec.timeMs > 0;
    if (hasTrace) this.queueTrace(idx, rec, b!, isPlayer);
    this.bufs[idx] = null;
    const c = this.car(idx);
    if (c.name.startsWith('Car ') && name) Object.assign(c, { name, teamId, isPlayer });
    this.upsert(idx, { ...rec, hasTrace });
  }

  /** Authoritative lap/sector times + validity from the SessionHistory packet. */
  mergeHistory(idx: number, laps: HistoryLap[]) {
    if (!this.active) return;
    laps.forEach((h, i) => {
      if (h.timeMs <= 0) return;
      const lap = i + 1;
      if (this.removedLaps.has(repo.lapKey(idx, lap))) return;
      const old = this.meta!.cars.find((c) => c.idx === idx)?.laps.find((l) => l.lap === lap);
      if (old && old.timeMs === h.timeMs && old.s1 === h.s1 && old.s2 === h.s2 && old.s3 === h.s3 && old.valid === h.valid) return;
      this.upsert(idx, { ...old, lap, ...h, hasTrace: old?.hasTrace ?? false }); // keeps the strategy columns
    });
  }

  private upsert(idx: number, rec: LapRecord) {
    const c = this.car(idx);
    const k = c.laps.findIndex((l) => l.lap === rec.lap);
    if (k >= 0) c.laps[k] = rec;
    else { c.laps.push(rec); c.laps.sort((a, b) => a.lap - b.lap); }
    c.bestLap = bestLapOf(c);
    this.dirtyLaps.add(repo.lapKey(idx, rec.lap));
    this.dirty = this.changed = true;
  }

  /** Keep the trace until the next write, so it lands in the same transaction as its lap. */
  private queueTrace(idx: number, rec: Omit<LapRecord, 'hasTrace'>, b: Buf, player: boolean) {
    const ch = {} as LapTrace['ch'];
    for (const c of TRACE_CHANNELS) {
      const k = ROUND[c];
      ch[c] = Array.from(b.ch[c], (v) => (Number.isNaN(v) ? null : Math.round(v * k) / k));
    }
    this.pendingTraces.push({ row: { car: idx, lap: rec.lap, v: TRACE_VERSION, binM: BIN_M, n: this.n, ch }, player });
  }

  /** Write what changed to the database (one transaction). Does not notify clients. */
  persist() {
    const m = this.meta;
    if (!m || (!this.dirty && !this.pendingTraces.length)) return;
    m.updatedAt = Date.now();
    const traces = this.pendingTraces;
    this.pendingTraces = [];
    try {
      repo.tx(() => {
        repo.saveSession(m, this.dirtyLaps);
        for (const t of traces) repo.putTrace(m.uid, t.row);
      });
    } catch (err) {
      console.error('[history] write failed:', (err as Error).message);
      this.pendingTraces = [...traces, ...this.pendingTraces];
      return;
    }
    this.dirtyLaps.clear();
    this.dirty = false;
    // The first clean player lap of a track without an outline provides it.
    if (!this.outlineDone) {
      for (const t of traces) {
        if (!t.player) continue;
        const tr: LapTrace = { v: t.row.v, uid: m.uid, car: t.row.car, lap: t.row.lap, timeMs: 0, binM: t.row.binM, n: t.row.n, ch: t.row.ch };
        if (repo.recordOutline(m.trackId, tr)) { console.log(`[tracks] outline of track ${m.trackId} recorded`); this.outlineDone = true; break; }
      }
    }
  }

  flush() {
    if (!this.meta) return;
    this.persist();
    if (this.changed) { this.changed = false; this.onChange(this.meta); }
  }

  // ---- edit API (the session browser)

  /** Rename / annotate a stored session. */
  patch(uid: string, p: { name?: string; notes?: string; tags?: string[] }): boolean {
    if (this.meta?.uid === uid) {
      this.persist();
      if (p.name != null) this.meta.name = p.name;
      if (p.notes != null) this.meta.notes = p.notes;
      if (p.tags != null) this.meta.tags = p.tags;
      this.changed = true;
    }
    if (!repo.patchSession(uid, p)) return false;
    this.flush();
    this.onListChange();
    return true;
  }

  /** Delete one lap (and its trace) of a stored session, e.g. a lap with a cut or an off. */
  removeLap(uid: string, car: number, lap: number): boolean {
    if (!validUid(uid) || !Number.isInteger(car) || !Number.isInteger(lap)) return false;
    const m = this.meta;
    if (m?.uid === uid) {
      this.persist();
      const c = m.cars.find((x) => x.idx === car);
      if (!c?.laps.some((l) => l.lap === lap)) return false;
      c.laps = c.laps.filter((l) => l.lap !== lap);
      c.bestLap = bestLapOf(c);
      this.removedLaps.add(repo.lapKey(car, lap));
      this.dirtyLaps.delete(repo.lapKey(car, lap));
      this.pendingTraces = this.pendingTraces.filter((t) => t.row.car !== car || t.row.lap !== lap);
      this.changed = true;
    }
    const best = repo.deleteLap(uid, car, lap);
    if (best == null && m?.uid !== uid) return false;
    this.flush();
    this.onListChange();
    return true;
  }

  /** Add a session from an export file. Returns its uid; throws 'exists' if it is already stored. */
  import(x: SessionExport, replace = false): string {
    if (x?.meta?.uid && this.meta?.uid === String(x.meta.uid)) throw new Error('exists'); // the session being recorded or just ended
    const uid = repo.importSession(x, replace);
    this.onListChange();
    return uid;
  }

  // ---- read API
  list(filter: SessionFilter = {}): SessionListItem[] {
    this.persist();
    const liveUid = this.active ? this.meta!.uid : undefined;
    return repo.listSessions(filter, this.meta?.uid).map((s) => {
      const live = s.uid === liveUid;
      // Left open by a crash or a killed server: the last update is the best guess for when it ended.
      return { ...s, live, endedAt: live ? null : s.endedAt ?? s.updatedAt };
    });
  }

  getMeta(uid: string): SessionMeta | null {
    if (this.meta?.uid === uid) return this.meta;
    return repo.loadMeta(uid);
  }

  /** The stored trace of a lap as a JSON string, or null. */
  getTraceJson(uid: string, car: number, lap: number): string | null {
    if (this.meta?.uid === uid) this.persist(); // a lap that just ended may still be waiting to be written
    return repo.getTraceJson(uid, car, lap);
  }

  getTrace(uid: string, car: number, lap: number): LapTrace | null {
    const j = this.getTraceJson(uid, car, lap);
    return j ? (JSON.parse(j) as LapTrace) : null;
  }
}

function bestLapOf(c: CarLaps): number {
  let best: LapRecord | null = null;
  for (const l of c.laps) if (l.valid && l.timeMs > 0 && (!best || l.timeMs < best.timeMs)) best = l;
  return best?.lap ?? 0;
}
