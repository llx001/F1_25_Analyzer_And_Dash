// Track outline: a stored, downsampled polyline of the circuit (game world x/z), built from one clean lap.
import { fillGaps } from './corners.ts';
import { OUTLINE_STEP_M, type LapTrace } from './types.ts';

const MIN_COVERAGE = 0.97; // fraction of bins that must have a position

/** One point every OUTLINE_STEP_M metres from the start line, or null if the lap doesn't cover the whole track. */
export function buildOutline(tr: LapTrace): [number, number][] | null {
  const n = tr.n;
  const covered = (a: (number | null)[] | undefined) => !!a && a.reduce<number>((k, v) => k + (v == null ? 0 : 1), 0) >= n * MIN_COVERAGE;
  if (!covered(tr.ch.x) || !covered(tr.ch.z)) return null;
  const xs = fillGaps(tr.ch.x, n), zs = fillGaps(tr.ch.z, n);
  if (!xs || !zs) return null;
  const step = Math.max(1, Math.round(OUTLINE_STEP_M / tr.binM));
  const out: [number, number][] = [];
  for (let i = 0; i < n; i += step) out.push([Math.round(xs[i] * 10) / 10, Math.round(zs[i] * 10) / 10]);
  return out;
}

/** Stored outline -> one point per trace bin (binM metres), interpolating between the stored points. */
export function expandOutline(pts: [number, number][], n: number, binM: number): [number, number][] {
  const out: [number, number][] = [];
  if (!pts.length) return out;
  for (let i = 0; i < n; i++) {
    const f = (i * binM) / OUTLINE_STEP_M;
    const k = Math.min(Math.floor(f), pts.length - 1);
    const a = pts[k], b = pts[Math.min(k + 1, pts.length - 1)], t = Math.min(f - k, 1);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
