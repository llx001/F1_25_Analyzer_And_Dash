// Lap history: lap times for every car plus a full telemetry trace per completed lap.
// Persisted under data/sessions/<uid>/ so it survives server restarts (tsx watch reloads).
//   meta.json            SessionMeta (lap times for all cars)
//   <car>-<lap>.json     LapTrace (channels binned by lap distance)
import fs from 'node:fs';
import path from 'node:path';
import {
  TRACE_CHANNELS, TRACE_VERSION, type CarLaps, type LapRecord, type LapTrace, type Participant, type SessionInfo,
  type SessionListItem, type SessionMeta, type TraceChannel,
} from '../shared/types.ts';
import { BIN_M, binCount } from '../shared/constants.ts';
import type { HistoryLap } from './parser.ts';

export const DATA_ROOT = path.resolve('data/sessions');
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

const validUid = (uid: string) => /^\d+$/.test(uid);

/** After the game's Session Ended event, SessionHistory packets still carry the final lap times. */
const END_GRACE_MS = 3000;

export class History {
  /** The current session. Once it has `endedAt` it is closed: kept for the dashboard, but nothing more is recorded. */
  meta: SessionMeta | null = null;
  private n = 0;
  private bufs: (Buf | null)[] = [];
  private dirty = false;
  private changed = false;
  private endTimer: NodeJS.Timeout | null = null;
  /** A deleted session's uid: the game keeps sending packets for it, which must not bring it back. */
  private removedUid = '';

  constructor(
    private onChange: (meta: SessionMeta | null) => void,
    private onListChange: () => void,
  ) {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    setInterval(() => this.flush(), 1000).unref();
  }

  /** Recording: there is a session and it has not been closed. */
  get active() { return !!this.meta && !this.meta.endedAt; }

  private dir(uid = this.meta!.uid) { return path.join(DATA_ROOT, uid); }

  /** Called whenever a Session packet arrives. Loads an existing session from disk after a restart. */
  begin(uid: string, s: SessionInfo) {
    if (!s.trackLength || !validUid(uid) || this.meta?.uid === uid || this.removedUid === uid) return;
    this.close(); // the game moved on to another session
    this.flush();
    const file = path.join(this.dir(uid), 'meta.json');
    this.meta = fs.existsSync(file)
      ? (JSON.parse(fs.readFileSync(file, 'utf8')) as SessionMeta)
      : { uid, trackId: s.trackId, trackLength: s.trackLength, sessionType: s.sessionType,
          startedAt: Date.now(), updatedAt: Date.now(), cars: [] };
    this.n = binCount(this.meta.trackLength);
    this.bufs = [];
    this.changed = true;
    this.onListChange();
    console.log(`[history] session ${uid} (${this.meta.cars.reduce((a, c) => a + c.laps.length, 0)} laps on disk${this.meta.endedAt ? ', already ended' : ''})`);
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
    const current = this.meta?.uid === uid; // may not be on disk yet
    if (!current && !fs.existsSync(this.dir(uid))) return false;
    if (current) {
      if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
      // Drop it from memory first, so the periodic flush can't write it back.
      this.meta = null;
      this.bufs = [];
      this.dirty = this.changed = false;
      this.removedUid = uid;
      this.onChange(null);
    }
    fs.rmSync(this.dir(uid), { recursive: true, force: true });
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
    for (const c of this.meta.cars) {
      const p = list[c.idx];
      const name = p?.name || c.name;
      const teamId = p?.teamId ?? c.teamId;
      const isPlayer = c.idx === playerIdx;
      if (name !== c.name || teamId !== c.teamId || isPlayer !== c.isPlayer) {
        Object.assign(c, { name, teamId, isPlayer });
        this.dirty = this.changed = true;
      }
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
  lapCompleted(idx: number, rec: Omit<LapRecord, 'hasTrace'>, name: string, teamId: number, isPlayer: boolean) {
    if (!this.active) return;
    const b = this.bufs[idx];
    const hasTrace = !!b && b.lapNum === rec.lap && b.count / this.n >= MIN_COVERAGE && rec.timeMs > 0;
    if (hasTrace) this.writeTrace(idx, rec, b!);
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
      const old = this.meta!.cars.find((c) => c.idx === idx)?.laps.find((l) => l.lap === lap);
      if (old && old.timeMs === h.timeMs && old.s1 === h.s1 && old.s2 === h.s2 && old.s3 === h.s3 && old.valid === h.valid) return;
      this.upsert(idx, { lap, ...h, hasTrace: old?.hasTrace ?? false });
    });
  }

  private upsert(idx: number, rec: LapRecord) {
    const c = this.car(idx);
    const k = c.laps.findIndex((l) => l.lap === rec.lap);
    if (k >= 0) c.laps[k] = rec;
    else { c.laps.push(rec); c.laps.sort((a, b) => a.lap - b.lap); }
    let best: LapRecord | null = null;
    for (const l of c.laps) if (l.valid && l.timeMs > 0 && (!best || l.timeMs < best.timeMs)) best = l;
    c.bestLap = best?.lap ?? 0;
    this.dirty = this.changed = true;
  }

  private writeTrace(idx: number, rec: Omit<LapRecord, 'hasTrace'>, b: Buf) {
    const ch = {} as LapTrace['ch'];
    for (const c of TRACE_CHANNELS) {
      const k = ROUND[c];
      ch[c] = Array.from(b.ch[c], (v) => (Number.isNaN(v) ? null : Math.round(v * k) / k));
    }
    const trace: LapTrace = { v: TRACE_VERSION, uid: this.meta!.uid, car: idx, lap: rec.lap, timeMs: rec.timeMs, binM: BIN_M, n: this.n, ch };
    fs.mkdirSync(this.dir(), { recursive: true });
    fs.writeFile(path.join(this.dir(), `${idx}-${rec.lap}.json`), JSON.stringify(trace), (err) => {
      if (err) console.error('[history] trace write failed', err.message);
    });
  }

  flush() {
    if (!this.meta) return;
    if (this.dirty) {
      this.meta.updatedAt = Date.now();
      fs.mkdirSync(this.dir(), { recursive: true });
      fs.writeFileSync(path.join(this.dir(), 'meta.json'), JSON.stringify(this.meta));
      this.dirty = false;
    }
    if (this.changed) { this.changed = false; this.onChange(this.meta); }
  }

  // ---- read API
  list(): SessionListItem[] {
    const out: SessionListItem[] = [];
    for (const uid of fs.readdirSync(DATA_ROOT)) {
      const m = this.getMeta(uid);
      if (!m) continue;
      const laps = m.cars.reduce((a, c) => a + c.laps.length, 0);
      const current = uid === this.meta?.uid;
      if (!laps && !current) continue;
      const live = current && this.active;
      const me = m.cars.find((c) => c.isPlayer);
      out.push({ uid, trackId: m.trackId, sessionType: m.sessionType, startedAt: m.startedAt,
        updatedAt: m.updatedAt, laps, live,
        // Left open by a crash or a killed server: the last update is the best guess for when it ended.
        endedAt: live ? null : m.endedAt ?? m.updatedAt,
        bestMs: me?.laps.find((l) => l.lap === me.bestLap)?.timeMs ?? 0 });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getMeta(uid: string): SessionMeta | null {
    if (this.meta?.uid === uid) return this.meta;
    if (!validUid(uid)) return null;
    try { return JSON.parse(fs.readFileSync(path.join(this.dir(uid), 'meta.json'), 'utf8')); } catch { return null; }
  }

  tracePath(uid: string, car: number, lap: number): string | null {
    if (!validUid(uid) || !Number.isInteger(car) || !Number.isInteger(lap)) return null;
    const p = path.join(this.dir(uid), `${car}-${lap}.json`);
    return fs.existsSync(p) ? p : null;
  }
}
