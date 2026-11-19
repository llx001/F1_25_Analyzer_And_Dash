// Helpers for stored lap traces: time <-> distance lookups used by playback.
import type { LapTrace, SessionMeta, CarLaps, LapRecord } from '../../shared/types';

export interface TimeIndex { t: number[]; d: number[]; x: number[]; z: number[]; bin: number[]; duration: number; }

/** Monotonic (time, distance, position) samples of a lap, skipping empty bins. */
export function buildIndex(tr: LapTrace): TimeIndex {
  const ix: TimeIndex = { t: [], d: [], x: [], z: [], bin: [], duration: tr.timeMs };
  const { time, x, z } = tr.ch;
  let last = -1;
  for (let i = 0; i < tr.n; i++) {
    const t = time[i];
    if (t == null || t <= last) continue;
    last = t;
    ix.t.push(t); ix.d.push(i * tr.binM); ix.x.push(x[i] ?? NaN); ix.z.push(z[i] ?? NaN); ix.bin.push(i);
  }
  if (!ix.duration) ix.duration = last;
  return ix;
}

export interface Pos { dist: number; x: number; z: number; bin: number; }

/** Where the car was `tMs` into the lap (linear interpolation between samples). */
export function atTime(ix: TimeIndex, tMs: number): Pos | null {
  const n = ix.t.length;
  if (!n) return null;
  if (tMs <= ix.t[0]) return { dist: ix.d[0], x: ix.x[0], z: ix.z[0], bin: ix.bin[0] };
  if (tMs >= ix.t[n - 1]) return { dist: ix.d[n - 1], x: ix.x[n - 1], z: ix.z[n - 1], bin: ix.bin[n - 1] };
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ix.t[mid] <= tMs) lo = mid; else hi = mid; }
  const f = (tMs - ix.t[lo]) / (ix.t[hi] - ix.t[lo]);
  const lerp = (a: number[]) => a[lo] + (a[hi] - a[lo]) * f;
  return { dist: lerp(ix.d), x: lerp(ix.x), z: lerp(ix.z), bin: f < 0.5 ? ix.bin[lo] : ix.bin[hi] };
}

/** Lap time at a given distance (used when clicking a chart to seek). */
export function timeAtDist(ix: TimeIndex, dist: number): number {
  const n = ix.d.length;
  if (!n) return 0;
  let lo = 0, hi = n - 1;
  if (dist <= ix.d[0]) return ix.t[0];
  if (dist >= ix.d[n - 1]) return ix.t[n - 1];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ix.d[mid] <= dist) lo = mid; else hi = mid; }
  const f = (dist - ix.d[lo]) / (ix.d[hi] - ix.d[lo]);
  return ix.t[lo] + (ix.t[hi] - ix.t[lo]) * f;
}

export const bestLapOf = (c: CarLaps | undefined): LapRecord | undefined =>
  c?.laps.find((l) => l.lap === c.bestLap);

/** Pick a sensible default lap to show for a car: best lap with a trace, else the latest with a trace. */
export function defaultLap(c: CarLaps | undefined): number | null {
  if (!c) return null;
  const traced = c.laps.filter((l) => l.hasTrace);
  const best = traced.filter((l) => l.valid).sort((a, b) => a.timeMs - b.timeMs)[0];
  return (best ?? traced.at(-1))?.lap ?? null;
}

export const carOf = (meta: SessionMeta | null, idx: number | null) =>
  idx == null ? undefined : meta?.cars.find((c) => c.idx === idx);
