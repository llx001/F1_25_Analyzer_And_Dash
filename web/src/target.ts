// Target race pace: the lap time you should be doing right now, for judging consistency in a race.
//
// Comparing with your best lap is unfair in a race (one lap with a tow, fresh tyres or low fuel sets a bar
// you can't hold), and comparing with the previous lap swings with every mistake. The target is instead:
//   rolling  the average of your last N clean laps (default 5)
//   stint    the average of the clean laps on the current set of tyres
//   manual   a time you type in
// Clean = valid, not lap 1, not an in- or out-lap, and not an outlier: laps more than `cutoffPct` slower
// than the median of the candidates (traffic, a mistake) and laps over 110% of your best (safety car) are left out.
//
// The target can be the reference for the live delta ("Target pace" in the reference picker): the clean lap
// closest to the target is used as the shape, with its times scaled so the lap adds up to the target.
import { useSyncExternalStore } from 'react';
import type { LapRecord, LapTrace } from '../../shared/types';

export type TargetMode = 'rolling' | 'stint' | 'manual';
export interface TargetCfg { mode: TargetMode; n: number; cutoffPct: number; manualMs: number; }
export interface Target { ms: number; n: number; sd: number; laps: number[]; }

const KEY = 'raceTarget';
const DEFAULTS: TargetCfg = { mode: 'rolling', n: 5, cutoffPct: 2, manualMs: 0 };
const SC_PCT = 10; // laps this much slower than the best clean lap are never pace laps

function load(): TargetCfg {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}) }; } catch { return DEFAULTS; }
}

let cfg = load();
let rev = 0;
const listeners = new Set<() => void>();
export const targetCfg = () => cfg;
export function setTargetCfg(p: Partial<TargetCfg>) {
  cfg = { ...cfg, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
  rev++;
  listeners.forEach((f) => f());
}
/** Re-render on settings changes; returns the settings. */
export function useTargetCfg(): TargetCfg {
  useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => rev);
  return cfg;
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Laps that could count as pace laps: valid, timed, not lap 1, not in/out laps. */
export function candidates(laps: LapRecord[]): LapRecord[] {
  const byLap = new Map(laps.map((l) => [l.lap, l]));
  return laps.filter((l) => l.valid && l.timeMs > 0 && l.lap > 1 && !l.pitted && !byLap.get(l.lap - 1)?.pitted);
}

/** Why a lap doesn't count toward the target ('' when it does), as of the laps before it. */
export function excluded(l: LapRecord, laps: LapRecord[]): string {
  if (l.lap <= 1) return 'lap 1';
  if (l.pitted) return 'pit';
  if (laps.find((x) => x.lap === l.lap - 1)?.pitted) return 'out-lap';
  if (!l.valid) return 'invalid';
  const c = candidates(laps);
  const best = Math.min(...c.map((x) => x.timeMs), Infinity);
  if (l.timeMs > best * (1 + SC_PCT / 100)) return 'slow (SC?)';
  return '';
}

/**
 * The target as it stood before lap `beforeLap` (default: now, using every lap). Using only earlier laps
 * keeps the history fair: each lap is judged against the target you were chasing at the time.
 */
export function targetOf(all: LapRecord[], c: TargetCfg = cfg, beforeLap = Infinity): Target | null {
  if (c.mode === 'manual') return c.manualMs > 0 ? { ms: c.manualMs, n: 0, sd: 0, laps: [] } : null;
  const laps = all.filter((l) => l.lap < beforeLap);
  let pool = candidates(laps);
  if (!pool.length) return null;
  const best = Math.min(...pool.map((l) => l.timeMs));
  pool = pool.filter((l) => l.timeMs <= best * (1 + SC_PCT / 100));
  if (c.mode === 'stint') {
    const lastPit = Math.max(0, ...laps.filter((l) => l.pitted).map((l) => l.lap));
    pool = pool.filter((l) => l.lap > lastPit + 1);
  } else {
    pool = pool.slice(-Math.max(c.n * 2, c.n + 3)); // room for the outliers dropped next
  }
  if (!pool.length) return null;
  const med = median(pool.map((l) => l.timeMs));
  pool = pool.filter((l) => l.timeMs <= med * (1 + c.cutoffPct / 100));
  if (c.mode === 'rolling') pool = pool.slice(-c.n);
  if (!pool.length) return null;
  const v = pool.map((l) => l.timeMs);
  const ms = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - ms) ** 2, 0) / (v.length - 1)) : 0;
  return { ms, n: v.length, sd, laps: pool.map((l) => l.lap) };
}

export function describe(c: TargetCfg = cfg): string {
  return c.mode === 'manual' ? 'set by you' : c.mode === 'stint' ? 'stint average' : `average of last ${c.n}`;
}

/** The lap (with a stored trace) that best represents the target: the counted lap closest to it. */
export function shapeLap(all: LapRecord[], t: Target): LapRecord | undefined {
  const traced = all.filter((l) => l.hasTrace);
  const pool = traced.filter((l) => t.laps.includes(l.lap));
  const from = pool.length ? pool : candidates(traced);
  return from.reduce<LapRecord | undefined>((a, l) => (!a || Math.abs(l.timeMs - t.ms) < Math.abs(a.timeMs - t.ms) ? l : a), undefined);
}

/** A copy of a trace with its time channel stretched so the lap takes `ms`. */
export function scaleTrace(tr: LapTrace, ms: number): LapTrace {
  const k = tr.timeMs > 0 ? ms / tr.timeMs : 1;
  return { ...tr, timeMs: ms, ch: { ...tr.ch, time: tr.ch.time.map((v) => (v == null ? null : v * k)) } };
}
