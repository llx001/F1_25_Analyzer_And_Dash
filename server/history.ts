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

export class History {
  meta: SessionMeta | null = null;
  private n = 0;
  private bufs: (Buf | null)[] = [];
  private dirty = false;
  private changed = false;

  constructor(private onChange: (meta: SessionMeta) => void) {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    setInterval(() => this.flush(), 1000).unref();
  }

  private dir(uid = this.meta!.uid) { return path.join(DATA_ROOT, uid); }

  /** Called whenever a Session packet arrives. Loads an existing session from disk after a restart. */
  begin(uid: string, s: SessionInfo) {
    if (!s.trackLength || !validUid(uid) || this.meta?.uid === uid) return;
    this.flush();
    const file = path.join(this.dir(uid), 'meta.json');
    this.meta = fs.existsSync(file)
      ? (JSON.parse(fs.readFileSync(file, 'utf8')) as SessionMeta)
      : { uid, trackId: s.trackId, trackLength: s.trackLength, sessionType: s.sessionType,
          startedAt: Date.now(), updatedAt: Date.now(), cars: [] };
    this.n = binCount(this.meta.trackLength);
    this.bufs = [];
    this.changed = true;
    console.log(`[history] session ${uid} (${this.meta.cars.reduce((a, c) => a + c.laps.length, 0)} laps on disk)`);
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
    if (!this.meta) return;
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
    if (!this.meta || f.lapDistance < 0) return;
    let b = this.bufs[idx];
    if (!b || b.lapNum !== f.lapNum) b = this.bufs[idx] = newBuf(this.n, f.lapNum);
    const i = Math.floor(f.lapDistance / BIN_M);
    if (i >= this.n) return;
    if (!b.filled[i]) { b.filled[i] = 1; b.count++; }
    for (const c of TRACE_CHANNELS) b.ch[c][i] = f[c];
  }

  /** A car crossed the line. rec comes from LapData (session history packets refine it later). */
  lapCompleted(idx: number, rec: Omit<LapRecord, 'hasTrace'>, name: string, teamId: number, isPlayer: boolean) {
    if (!this.meta) return;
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
    if (!this.meta) return;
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
      if (!laps && uid !== this.meta?.uid) continue;
      out.push({ uid, trackId: m.trackId, sessionType: m.sessionType, startedAt: m.startedAt,
        updatedAt: m.updatedAt, laps, live: uid === this.meta?.uid });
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
