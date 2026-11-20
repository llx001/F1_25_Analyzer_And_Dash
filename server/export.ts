// CSV exports of stored laps for analysis outside the dashboard (Excel, pandas, ...).
import fs from 'node:fs';
import { TRACE_CHANNELS, type LapTrace, type SessionMeta } from '../shared/types.ts';
import { TRACKS } from '../shared/constants.ts';
import { cornerMetrics, detectCorners } from '../shared/corners.ts';
import type { History } from './history.ts';

const cell = (v: unknown): string => {
  if (v == null || (typeof v === 'number' && !isFinite(v))) return '';
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (header: string[], rows: unknown[][]) =>
  [header.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n') + '\n';

export const fileBase = (m: SessionMeta) =>
  `${(TRACKS[m.trackId] ?? `track${m.trackId}`).replace(/[^\w-]+/g, '_')}-${m.uid}`;

export function readTrace(h: History, uid: string, car: number, lap: number): LapTrace | null {
  const p = h.tracePath(uid, car, lap);
  if (!p) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) as LapTrace; } catch { return null; }
}

/** One row per distance bin, all channels (missing channels in old traces are empty). */
export function traceCsv(tr: LapTrace): string {
  const rows = Array.from({ length: tr.n }, (_, i) => [i * tr.binM, ...TRACE_CHANNELS.map((c) => tr.ch[c]?.[i])]);
  return csv(['dist_m', ...TRACE_CHANNELS], rows);
}

/** Lap and sector times of every car in the session. */
export function lapsCsv(m: SessionMeta): string {
  const rows = m.cars.flatMap((c) => c.laps.map((l) => [
    c.idx, c.name, c.isPlayer ? 1 : 0, l.lap, l.timeMs, l.s1, l.s2, l.s3, l.valid ? 1 : 0, l.hasTrace ? 1 : 0,
    c.bestLap === l.lap ? 1 : 0,
  ]));
  return csv(['car', 'name', 'player', 'lap', 'time_ms', 's1_ms', 's2_ms', 's3_ms', 'valid', 'has_trace', 'best'], rows);
}

/**
 * Every traced lap of every car, measured per corner. Corners come from `ref` (car-lap), or by
 * default the session's fastest valid traced lap. Returns null if there is no usable trace.
 */
export function cornersCsv(h: History, m: SessionMeta, ref?: { car: number; lap: number }): string | null {
  if (!ref) {
    let best: { car: number; lap: number; t: number } | null = null;
    for (const c of m.cars) for (const l of c.laps) {
      if (l.hasTrace && l.valid && l.timeMs > 0 && (!best || l.timeMs < best.t)) best = { car: c.idx, lap: l.lap, t: l.timeMs };
    }
    if (!best) for (const c of m.cars) for (const l of c.laps) if (l.hasTrace && !best) best = { car: c.idx, lap: l.lap, t: l.timeMs };
    ref = best ?? undefined;
  }
  const refTrace = ref && readTrace(h, m.uid, ref.car, ref.lap);
  if (!refTrace) return null;
  const corners = detectCorners(refTrace);
  const rows: unknown[][] = [];
  for (const c of m.cars) for (const l of c.laps) {
    if (!l.hasTrace) continue;
    const tr = readTrace(h, m.uid, c.idx, l.lap);
    const ms = tr && cornerMetrics(tr, corners);
    if (!ms) continue;
    ms.forEach((x, k) => {
      const k0 = corners[k];
      rows.push([
        c.idx, c.name, l.lap, l.valid ? 1 : 0, l.timeMs, k0.name, k0.flat ? 1 : 0, k0.entry, k0.apex, k0.exit,
        x.brakePoint, x.brakeToApex, x.entrySpeed, x.minSpeed, x.minSpeedAt, x.throttlePickup, x.exitSpeed,
        x.tEntry, x.timeMs, x.invalid ? 1 : 0,
      ]);
    });
  }
  return csv([
    'car', 'name', 'lap', 'lap_valid', 'lap_time_ms', 'corner', 'flat', 'entry_m', 'apex_m', 'exit_m',
    'brake_point_m', 'brake_to_apex_m', 'entry_kmh', 'min_kmh', 'min_at_m', 'throttle_pickup_m', 'exit_kmh',
    't_entry_ms', 'corner_time_ms', 'corner_invalid',
  ], rows);
}
