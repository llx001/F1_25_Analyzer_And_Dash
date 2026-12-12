// Turn-by-turn and sector-by-sector analysis of one driver's laps in a session (Pace screen).
//
// The lap is cut into segments that cover it end to end: every corner zone, and the straight between
// one corner's exit and the next corner's entry. Each stored lap is timed through every segment, so
//   - the ideal lap is the sum of the best time through each segment,
//   - "loss" for a lap in a segment is its time minus the best time anyone (any lap) did there,
//   - per-corner driving metrics (brake point, apex speed, throttle pickup) explain where it came from.
import { useEffect, useMemo, useState } from 'react';
import { cornerMetrics, cornersFor, fillGaps, stat, type Corner, type CornerMetric, type Stat } from '../../shared/corners';
import type { CarLaps, LapRecord, LapTrace } from '../../shared/types';
import { fetchTrace } from './api';
import { useTrack } from './useTrack';

const MIN_STRAIGHT_M = 30; // shorter gaps between corners are folded into the corner before

export interface Segment {
  id: number;
  name: string; // T4, or T3–T4 for a straight
  from: number; // m
  to: number; // m
  corner: Corner | null; // null for a straight
}

export interface LapPace {
  rec: LapRecord;
  trace: LapTrace;
  /** ms through each segment (null when the trace has a hole there). */
  seg: (number | null)[];
  /** Per corner metrics, indexed like Pace.corners. */
  corners: CornerMetric[] | null;
}

export interface SegStat {
  seg: Segment;
  best: number | null; // ms
  bestLap: number | null;
  mean: number | null;
  sd: number | null;
  /** Mean time lost vs the best pass, ms (over the laps used for stats). */
  meanLoss: number;
}

export interface Pace {
  segments: Segment[];
  corners: Corner[];
  laps: LapPace[]; // every traced lap, in lap order
  stats: SegStat[];
  /** Laps used for best/mean (valid only, unless invalid laps are included). */
  used: LapPace[];
  idealMs: number | null;
  /** Corner metric stats per corner over the used laps. */
  cornerStats: { brakeToApex: Stat | null; minSpeed: Stat | null; exitSpeed: Stat | null; pickup: Stat | null }[];
}

/** Cut the lap into corner zones and the straights between them. */
export function segmentsOf(corners: Corner[], trackLength: number): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  const push = (from: number, to: number, corner: Corner | null, name: string) => out.push({ id: out.length, name, from, to, corner });
  corners.forEach((c, k) => {
    const prev = corners[k - 1];
    if (c.entry - pos >= MIN_STRAIGHT_M) push(pos, c.entry, null, prev ? `${prev.name}–${c.name}` : `Start–${c.name}`);
    else if (out.length) out[out.length - 1].to = c.entry; // tiny gap: extend the previous corner
    push(out.length ? out[out.length - 1].to : 0, c.exit, c, c.name);
    pos = c.exit;
  });
  if (trackLength - pos > 1) push(pos, trackLength, null, corners.length ? `${corners.at(-1)!.name}–Line` : 'Lap');
  return out;
}

/** Time into the lap at a distance, from a filled time channel. */
function timeAt(time: Float64Array, d: number, bin: number): number {
  const f = d / bin, i = Math.max(0, Math.min(time.length - 1, Math.floor(f)));
  const j = Math.min(time.length - 1, i + 1);
  return time[i] + (time[j] - time[i]) * (f - i);
}

/** Whether there are real samples near a distance (fillGaps interpolates holes, we don't trust long ones). */
function sampledNear(tr: LapTrace, d: number, span = 4): boolean {
  const b = Math.round(d / tr.binM), t = tr.ch.time;
  for (let i = Math.max(0, b - span); i <= Math.min(tr.n - 1, b + span); i++) if (t[i] != null) return true;
  return false;
}

export function segmentTimes(tr: LapTrace, segs: Segment[], trackLength: number): (number | null)[] {
  const time = fillGaps(tr.ch.time, tr.n);
  if (!time) return segs.map(() => null);
  return segs.map((s) => {
    const atEnd = s.to >= trackLength - 1;
    const t0 = s.from <= 0 ? 0 : sampledNear(tr, s.from) ? timeAt(time, s.from, tr.binM) : null;
    const t1 = atEnd && tr.timeMs > 0 ? tr.timeMs : sampledNear(tr, s.to) ? timeAt(time, s.to, tr.binM) : null;
    return t0 == null || t1 == null || t1 <= t0 ? null : t1 - t0;
  });
}

export function analyse(laps: LapPace[], segs: Segment[], corners: Corner[], includeInvalid: boolean): Pace {
  const used = laps.filter((l) => (includeInvalid || l.rec.valid) && l.rec.timeMs > 0);
  const stats: SegStat[] = segs.map((seg, k) => {
    const vals = used.map((l) => ({ lap: l.rec.lap, v: l.seg[k] })).filter((x): x is { lap: number; v: number } => x.v != null);
    if (!vals.length) return { seg, best: null, bestLap: null, mean: null, sd: null, meanLoss: 0 };
    const b = vals.reduce((a, x) => (x.v < a.v ? x : a));
    const s = stat(vals.map((x) => x.v))!;
    return { seg, best: b.v, bestLap: b.lap, mean: s.mean, sd: vals.length > 1 ? s.sd : null, meanLoss: s.mean - b.v };
  });
  const idealMs = stats.every((s) => s.best != null) && stats.length ? stats.reduce((a, s) => a + s.best!, 0) : null;
  const cornerStats = corners.map((_, k) => {
    const ms = used.map((l) => l.corners?.[k]).filter((m): m is CornerMetric => !!m);
    return {
      brakeToApex: stat(ms.map((m) => m.brakeToApex)),
      minSpeed: stat(ms.map((m) => m.minSpeed)),
      exitSpeed: stat(ms.map((m) => m.exitSpeed)),
      pickup: stat(ms.map((m) => m.throttlePickup)),
    };
  });
  return { segments: segs, corners, laps, stats, used, idealMs, cornerStats };
}

/** Plain-language difference between one pass through a corner and another (e.g. average vs best). */
export function explain(m: CornerMetric | undefined, ref: CornerMetric | undefined): string {
  if (!m || !ref) return '';
  const p: string[] = [];
  if (m.brakeToApex != null && ref.brakeToApex != null) {
    const d = m.brakeToApex - ref.brakeToApex;
    if (Math.abs(d) >= 4) p.push(`brakes ${Math.round(Math.abs(d))} m ${d > 0 ? 'earlier' : 'later'}`);
  }
  const dv = m.minSpeed - ref.minSpeed;
  if (Math.abs(dv) >= 2) p.push(`apex ${dv > 0 ? '+' : '−'}${Math.round(Math.abs(dv))} km/h`);
  if (m.throttlePickup != null && ref.throttlePickup != null) {
    const d = m.throttlePickup - ref.throttlePickup;
    if (Math.abs(d) >= 5) p.push(`throttle ${Math.round(Math.abs(d))} m ${d > 0 ? 'later' : 'earlier'}`);
  }
  const de = m.exitSpeed - ref.exitSpeed;
  if (Math.abs(de) >= 3) p.push(`exit ${de > 0 ? '+' : '−'}${Math.round(Math.abs(de))} km/h`);
  return p.join(' · ');
}

/** Mean corner metric of a set of laps, as one synthetic pass (for "your average vs your best"). */
export function meanMetric(ms: CornerMetric[]): CornerMetric | undefined {
  if (!ms.length) return undefined;
  const avg = (f: (m: CornerMetric) => number | null) => {
    const v = ms.map(f).filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  return {
    brakePoint: avg((m) => m.brakePoint), brakeToApex: avg((m) => m.brakeToApex),
    minSpeed: avg((m) => m.minSpeed) ?? 0, minSpeedAt: avg((m) => m.minSpeedAt) ?? 0,
    throttlePickup: avg((m) => m.throttlePickup), entrySpeed: avg((m) => m.entrySpeed) ?? 0,
    exitSpeed: avg((m) => m.exitSpeed) ?? 0, tEntry: avg((m) => m.tEntry) ?? 0, timeMs: avg((m) => m.timeMs) ?? 0,
    invalid: false,
  };
}

/**
 * Load every traced lap of a car and analyse it. Corners come from the track database when it has them,
 * else they are detected on the car's best lap (and kept while that lap stays the best).
 */
export function usePace(uid: string | undefined, trackId: number | undefined, trackLength: number, car: CarLaps | undefined, includeInvalid: boolean) {
  const traced = useMemo(() => car?.laps.filter((l) => l.hasTrace && l.timeMs > 0) ?? [], [car]);
  const key = `${uid}/${car?.idx}/${traced.map((l) => `${l.lap}:${l.valid ? 1 : 0}`).join(',')}`;
  const [loaded, setLoaded] = useState<{ key: string; laps: { rec: LapRecord; trace: LapTrace }[] } | null>(null);
  const track = useTrack(trackId);

  useEffect(() => {
    if (!uid || !car || !traced.length) { setLoaded(null); return; }
    let cancelled = false;
    Promise.all(traced.map((rec) => fetchTrace(uid, car.idx, rec.lap).then((trace) => ({ rec, trace })).catch(() => null)))
      .then((res) => { if (!cancelled) setLoaded({ key, laps: res.filter((x): x is { rec: LapRecord; trace: LapTrace } => !!x) }); });
    return () => { cancelled = true; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = loaded?.laps ?? [];
  const refTrace = useMemo(() => {
    const valid = base.filter((l) => l.rec.valid);
    return (valid.length ? valid : base).reduce<{ rec: LapRecord; trace: LapTrace } | null>(
      (a, l) => (!a || l.rec.timeMs < a.rec.timeMs ? l : a), null)?.trace ?? null;
  }, [base]);

  const len = trackLength || (refTrace ? (refTrace.n - 1) * refTrace.binM : 0);
  const corners = useMemo(() => (refTrace && trackId != null ? cornersFor(trackId, refTrace) : []), [refTrace, trackId, track]);
  const segments = useMemo(() => (len ? segmentsOf(corners, len) : []), [corners, len]);
  const lapsPace = useMemo<LapPace[]>(() => base.map(({ rec, trace }) => ({
    rec, trace,
    seg: segmentTimes(trace, segments, len),
    corners: corners.length ? cornerMetrics(trace, corners) : null,
  })), [base, segments, corners, len]);

  const pace = useMemo(() => (segments.length ? analyse(lapsPace, segments, corners, includeInvalid) : null), [lapsPace, segments, corners, includeInvalid]);
  return { pace, loading: !!traced.length && loaded?.key !== key, refLap: refTrace?.lap ?? null };
}
