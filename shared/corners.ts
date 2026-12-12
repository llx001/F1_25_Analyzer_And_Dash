// Automatic corner detection and per-corner metrics on stored lap traces (pure, no DOM).
// Used by the Compare view and by the server's corners.csv export.
//
// Corners are detected once on a reference lap, then every lap is measured against the same
// zones (in metres of lap distance), so metrics from different laps and drivers line up.
import type { LapTrace } from './types.ts';

export interface Corner {
  id: number; // 0-based, lap-distance order
  name: string; // T1, T2, ...
  entry: number; // m
  apex: number; // m (minimum speed on the reference lap, or max curvature for flat corners)
  exit: number; // m
  flat: boolean; // taken without a clear speed minimum (no braking expected)
}

export interface CornerMetric {
  brakePoint: number | null; // m, onset of the braking event for this corner
  brakeToApex: number | null; // m between brake point and the reference apex
  minSpeed: number; // km/h
  minSpeedAt: number; // m
  throttlePickup: number | null; // m from the min-speed point to full throttle (>= 90% held 15 m)
  entrySpeed: number; // km/h at the zone entry
  exitSpeed: number; // km/h at the zone exit
  tEntry: number; // ms into the lap at the zone entry
  timeMs: number; // time spent in the zone
  invalid: boolean; // lap flagged invalid somewhere in the zone
}

export interface Stat { n: number; mean: number; sd: number; min: number; max: number; }

export interface CornerStats {
  corner: Corner;
  brakePoint: Stat | null;
  minSpeed: Stat | null;
  throttlePickup: Stat | null;
  time: Stat | null;
  /** Mean time lost per lap against the best time through this corner (ms). */
  meanLossMs: number;
}

// ---- tuning
const SMOOTH_M = 25; // speed smoothing window
const PROMINENCE_KMH = 10; // a speed dip must be at least this deep to count as a corner
const PROMINENCE_WINDOW_M = 800;
const MERGE_M = 60; // minima closer than this are one corner
const ENTRY_MAX_M = 400;
const EXIT_MAX_M = 300;
const FLAT_CURVATURE = 1 / 250; // rad/m (radius < 250 m)
const FLAT_MIN_LEN_M = 40;
const FLAT_MIN_TURN_RAD = 0.35; // ~20 degrees
const FLAT_HALF_ZONE_M = 150;
const BRAKE_ON = 10; // %
const THROTTLE_FULL = 90; // %
const THROTTLE_LIFT = 50; // %
const FULL_HOLD_M = 15;

type Arr = ArrayLike<number | null | undefined>;

/** Replace nulls by linear interpolation; leading/trailing gaps take the nearest value. */
export function fillGaps(a: Arr | undefined, n: number): Float64Array | null {
  const out = new Float64Array(n);
  if (!a) return null;
  let prev = -1;
  for (let i = 0; i < n; i++) {
    const v = a[i];
    if (v == null || !isFinite(v)) continue;
    out[i] = v;
    if (prev < 0) out.fill(v, 0, i);
    else if (i - prev > 1) {
      const pv = out[prev];
      for (let k = prev + 1; k < i; k++) out[k] = pv + ((v - pv) * (k - prev)) / (i - prev);
    }
    prev = i;
  }
  if (prev < 0) return null;
  out.fill(out[prev], prev + 1);
  return out;
}

function smooth(a: Float64Array, w: number): Float64Array {
  const n = a.length, h = Math.max(0, Math.floor(w / 2));
  const out = new Float64Array(n);
  let sum = 0, cnt = 0;
  for (let i = 0; i < Math.min(n, h); i++) { sum += a[i]; cnt++; }
  for (let i = 0; i < n; i++) {
    if (i + h < n) { sum += a[i + h]; cnt++; }
    if (i - h - 1 >= 0) { sum -= a[i - h - 1]; cnt--; }
    out[i] = sum / cnt;
  }
  return out;
}

// ---- stored corners (the track database). Whoever loads a track row (the server, or the web app after
// GET /api/tracks/:id) registers its corners here; cornersFor() then prefers them over detection.
const stored = new Map<number, Corner[]>();

/** Register (or, with null/empty, forget) the corners stored for a track. */
export function setStoredCorners(trackId: number, corners: Corner[] | null) {
  if (corners?.length) stored.set(trackId, corners);
  else stored.delete(trackId);
}

/** Corner zones for a track: the stored ones when there are any, else detected on the reference lap. */
export function cornersFor(trackId: number, refTrace: LapTrace): Corner[] {
  return stored.get(trackId) ?? detectCorners(refTrace);
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Corner zones from one (reference) lap. */
export function detectCorners(tr: LapTrace): Corner[] {
  const n = tr.n, bin = tr.binM;
  const raw = fillGaps(tr.ch.speed, n);
  if (!raw || n < 10) return [];
  const s = smooth(raw, Math.round(SMOOTH_M / bin));

  // 1. local minima with enough prominence
  const win = Math.round(PROMINENCE_WINDOW_M / bin);
  let apices: number[] = [];
  for (let i = 2; i < n - 2; i++) {
    if (!(s[i] <= s[i - 1] && s[i] < s[i + 1])) continue;
    let left = s[i], right = s[i];
    for (let j = i - 1; j >= Math.max(0, i - win) && s[j] >= s[i]; j--) left = Math.max(left, s[j]);
    for (let j = i + 1; j < Math.min(n, i + win) && s[j] >= s[i]; j++) right = Math.max(right, s[j]);
    if (Math.min(left, right) - s[i] >= PROMINENCE_KMH) apices.push(i);
  }
  const merge = Math.round(MERGE_M / bin);
  apices = apices.reduce<number[]>((acc, i) => {
    const last = acc.at(-1);
    if (last != null && i - last < merge) { if (s[i] < s[last]) acc[acc.length - 1] = i; } else acc.push(i);
    return acc;
  }, []);

  type Raw = { apex: number; entry: number; exit: number; flat: boolean };
  // Zone = from the speed peak before the apex to the speed peak after it, bounded by the
  // neighbouring apices and the caps (small bumps in a plateau don't cut the zone short).
  const argmax = (lo: number, hi: number) => { let m = lo; for (let i = lo; i <= hi; i++) if (s[i] > s[m]) m = i; return m; };
  const found: Raw[] = apices.map((a, k) => {
    const lo = Math.max(k > 0 ? apices[k - 1] : 0, a - Math.round(ENTRY_MAX_M / bin));
    const hi = Math.min(k < apices.length - 1 ? apices[k + 1] : n - 1, a + Math.round(EXIT_MAX_M / bin));
    return { apex: a, entry: argmax(lo, a), exit: argmax(a, hi), flat: false };
  });

  // 2. flat-out corners from track curvature (needs x/z)
  const xs = fillGaps(tr.ch.x, n), zs = fillGaps(tr.ch.z, n);
  if (xs && zs) {
    const k = 2;
    const curv = new Float64Array(n);
    const head = (i: number) => Math.atan2(zs[Math.min(n - 1, i + k)] - zs[Math.max(0, i - k)], xs[Math.min(n - 1, i + k)] - xs[Math.max(0, i - k)]);
    for (let i = 1; i < n - 1; i++) curv[i] = wrapAngle(head(i + 1) - head(i - 1)) / (2 * bin);
    const c = smooth(curv, Math.round(30 / bin));
    let i = 0;
    while (i < n) {
      if (Math.abs(c[i]) < FLAT_CURVATURE) { i++; continue; }
      const sign = Math.sign(c[i]);
      let j = i, turn = 0, peak = i;
      while (j < n && Math.abs(c[j]) >= FLAT_CURVATURE && Math.sign(c[j]) === sign) {
        turn += c[j] * bin;
        if (Math.abs(c[j]) > Math.abs(c[peak])) peak = j;
        j++;
      }
      const len = (j - i) * bin;
      const near = found.some((f) => f.entry - 20 / bin <= peak && peak <= f.exit + 20 / bin);
      if (len >= FLAT_MIN_LEN_M && Math.abs(turn) >= FLAT_MIN_TURN_RAD && !near) {
        const h = Math.round(FLAT_HALF_ZONE_M / bin);
        found.push({ apex: peak, entry: Math.max(0, peak - h), exit: Math.min(n - 1, peak + h), flat: true });
      }
      i = j;
    }
  }

  // 3. order, de-overlap, name
  found.sort((a, b) => a.apex - b.apex);
  for (let k = 1; k < found.length; k++) {
    const p = found[k - 1], c = found[k];
    if (c.entry < p.exit) {
      const mid = Math.round((p.apex + c.apex) / 2);
      p.exit = Math.min(p.exit, mid);
      c.entry = Math.max(c.entry, mid);
    }
  }
  return found.map((f, id) => ({
    id, name: `T${id + 1}`, entry: f.entry * bin, apex: f.apex * bin, exit: f.exit * bin, flat: f.flat,
  }));
}

/** Value of a filled channel at a distance (linear between bins). */
function at(a: Float64Array, d: number, bin: number): number {
  const f = d / bin, i = Math.max(0, Math.min(a.length - 1, Math.floor(f)));
  const j = Math.min(a.length - 1, i + 1);
  return a[i] + (a[j] - a[i]) * (f - i);
}

/** Measure one lap against the given corner zones. */
export function cornerMetrics(tr: LapTrace, corners: Corner[]): CornerMetric[] | null {
  const n = tr.n, bin = tr.binM;
  const speed = fillGaps(tr.ch.speed, n), time = fillGaps(tr.ch.time, n);
  if (!speed || !time) return null;
  const brake = fillGaps(tr.ch.brake, n) ?? new Float64Array(n);
  const thr = fillGaps(tr.ch.throttle, n) ?? new Float64Array(n);
  const inv = tr.ch.invalid;
  const idx = (d: number) => Math.max(0, Math.min(n - 1, Math.round(d / bin)));
  const hold = Math.max(1, Math.round(FULL_HOLD_M / bin));

  return corners.map((c, k) => {
    const e = idx(c.entry), a = idx(c.apex), x = idx(c.exit);

    // min speed inside the zone
    let mi = e;
    for (let i = e; i <= x; i++) if (speed[i] < speed[mi]) mi = i;

    // braking event nearest the apex: last braking bin in [searchStart, apex + 20 m], walked back to its onset
    let brakePoint: number | null = null;
    const prevApex = k > 0 ? idx(corners[k - 1].apex) : 0;
    const searchStart = Math.max(prevApex, idx(c.entry - 100));
    let last = -1;
    for (let i = Math.min(n - 1, a + Math.round(20 / bin)); i >= searchStart; i--) if (brake[i] >= BRAKE_ON) { last = i; break; }
    if (last >= 0) {
      let on = last, gap = 0;
      for (let i = last - 1; i >= searchStart; i--) {
        if (brake[i] >= BRAKE_ON) { on = i; gap = 0; } else if (++gap > 2) break;
      }
      brakePoint = on * bin;
    }

    // throttle pickup: after the first lift in the zone, first point with full throttle held for 15 m
    let throttlePickup: number | null = null;
    let lift = -1;
    for (let i = Math.min(e, brakePoint != null ? idx(brakePoint) : e); i <= x; i++) if (thr[i] < THROTTLE_LIFT) { lift = i; break; }
    if (lift >= 0) {
      const limit = Math.min(n - hold, x + Math.round(200 / bin));
      for (let i = Math.max(lift, mi - Math.round(50 / bin)); i <= limit; i++) {
        let ok = true;
        for (let h = 0; h < hold; h++) if (thr[i + h] < THROTTLE_FULL) { ok = false; break; }
        if (ok) { throttlePickup = (i - mi) * bin; break; }
      }
    }

    let invalid = false;
    if (inv) for (let i = e; i <= x; i++) if (inv[i] === 1) { invalid = true; break; }

    const tEntry = at(time, c.entry, bin);
    return {
      brakePoint, brakeToApex: brakePoint == null ? null : c.apex - brakePoint,
      minSpeed: speed[mi], minSpeedAt: mi * bin, throttlePickup,
      entrySpeed: at(speed, c.entry, bin), exitSpeed: at(speed, c.exit, bin),
      tEntry, timeMs: at(time, c.exit, bin) - tEntry, invalid,
    };
  });
}

export function stat(values: (number | null | undefined)[]): Stat | null {
  const v = values.filter((x): x is number => x != null && isFinite(x));
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1)) : 0;
  return { n: v.length, mean, sd, min: Math.min(...v), max: Math.max(...v) };
}

/** Lap-to-lap consistency per corner over several laps of one driver. */
export function consistency(corners: Corner[], laps: CornerMetric[][]): CornerStats[] {
  return corners.map((corner, k) => {
    const ms = laps.map((l) => l[k]).filter(Boolean);
    const time = stat(ms.map((m) => m.timeMs));
    return {
      corner,
      brakePoint: stat(ms.map((m) => m.brakePoint)),
      minSpeed: stat(ms.map((m) => m.minSpeed)),
      throttlePickup: stat(ms.map((m) => m.throttlePickup)),
      time,
      meanLossMs: time ? time.mean - time.min : 0,
    };
  });
}
