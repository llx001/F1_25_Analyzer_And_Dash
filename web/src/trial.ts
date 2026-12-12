// Live corner analysis for the Trial view, kept outside React and fed every snapshot (after laps.ingest).
// Corners are detected on the reference lap. As the player drives through them, each corner is measured
// on the lap in progress and compared with the reference: time gained/lost, braking point, minimum speed.
// When a lap ends, the whole lap is analysed (this adds the throttle pickup, which needs distance after the corner).
import type { LapTrace, Snapshot } from '../../shared/types';
import { cornerMetrics, cornersFor, type Corner, type CornerMetric } from '../../shared/corners';
import { loadTrack } from './api';
import { BIN_M } from '../../shared/constants';
import { laps, type Trace } from './laps';

export interface CornerResult {
  corner: Corner;
  cur: CornerMetric;
  ref: CornerMetric;
  /** Time in the corner zone vs the reference, ms. Positive = slower (lost time). */
  dTimeMs: number;
  /** Braking distance before the apex vs the reference, m. Positive = braked earlier. */
  dBrake: number | null;
  /** Minimum speed vs the reference, km/h. Negative = slower. */
  dMin: number;
  /** Throttle pickup vs the reference, m. Positive = got back on the power later. */
  dPickup: number | null;
}

export interface LapAnalysis {
  num: number;
  timeMs: number;
  invalid: boolean;
  /** Every corner was measured (false when the lap was only partly recorded). */
  complete: boolean;
  /** vs the reference lap that was active when the lap ended, ms. null without a reference. */
  deltaMs: number | null;
  results: CornerResult[];
}

/** A corner counts as driven this far (m) after its exit, so the exit sample is in. */
const SETTLE_M = 10;

const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);

/** Wrap a recorded lap in the shape cornerMetrics expects. Only speed, throttle, brake and time are read. */
const asTrace = (t: Trace, lap: number): LapTrace => ({
  uid: '', car: 0, lap, timeMs: 0, binM: BIN_M, n: laps.n, ch: t as unknown as LapTrace['ch'],
});

/** Whether the lap has real samples around a distance (gaps are interpolated, but never invented at the ends). */
const sampled = (t: Trace, d: number) => {
  const b = Math.round(d / BIN_M);
  return t.time[b - 1] != null || t.time[b] != null || t.time[b + 1] != null;
};

/**
 * Compare the first `upTo` corners. Corners the lap has no samples for are left out: this happens
 * when the page was opened mid-lap or the connection dropped, and measuring them would be guesswork.
 */
function compare(corners: Corner[], t: Trace, cur: CornerMetric[], ref: CornerMetric[], upTo = corners.length): CornerResult[] {
  const out: CornerResult[] = [];
  corners.slice(0, upTo).forEach((corner, k) => {
    if (!sampled(t, corner.entry) || !sampled(t, corner.apex) || !sampled(t, corner.exit)) return;
    out.push({
      corner, cur: cur[k], ref: ref[k],
      dTimeMs: cur[k].timeMs - ref[k].timeMs,
      dBrake: diff(cur[k].brakeToApex, ref[k].brakeToApex),
      dMin: cur[k].minSpeed - ref[k].minSpeed,
      dPickup: diff(cur[k].throttlePickup, ref[k].throttlePickup),
    });
  });
  return out;
}

class Trial {
  version = 0;
  refTrace: LapTrace | null = null;
  corners: Corner[] = [];
  refMetrics: CornerMetric[] | null = null;
  /** Results for the corners already driven on the current lap, in order. */
  live: CornerResult[] = [];
  lastLap: LapAnalysis | null = null;

  private key = '';
  private lapNum = -1;
  private invalid = false;
  private settled = 0;
  private seenFinished = 0;

  ingest(s: Snapshot) {
    const l = s.player.lap;
    if (!l) return;
    if (laps.key !== this.key) { this.key = laps.key; this.reset(); }
    // When following the previous lap, laps.refFull is empty for about a second while the server's copy
    // is fetched. Keep the old corners meanwhile instead of blanking the strip.
    if (laps.refFull && laps.refFull !== this.refTrace) this.setRef(laps.refFull);

    if (laps.finishedSeq !== this.seenFinished) {
      this.seenFinished = laps.finishedSeq;
      this.onFinished(l.lastLapTimeMs);
    }
    if (l.currentLapNum !== this.lapNum) {
      this.lapNum = l.currentLapNum;
      this.invalid = false;
      this.live = [];
      this.settled = 0;
      this.version++;
    }
    if (l.currentLapInvalid) this.invalid = true;

    let settled = 0;
    while (settled < this.corners.length && this.corners[settled].exit + SETTLE_M <= laps.dist) settled++;
    if (settled !== this.settled) {
      this.settled = settled;
      this.measure();
    }
  }

  private reset() {
    this.refTrace = null; this.corners = []; this.refMetrics = null;
    this.live = []; this.lastLap = null;
    this.lapNum = -1; this.settled = 0; this.seenFinished = laps.finishedSeq; this.invalid = false;
    this.version++;
    // Stored corners (track database) replace the detected ones once the track has loaded.
    const key = this.key;
    loadTrack(laps.trackId).then((t) => {
      if (key === this.key && t.cornerList.length && this.refTrace) this.setRef(this.refTrace);
    }).catch(() => { /* detection keeps working without the database */ });
  }

  private setRef(tr: LapTrace) {
    this.refTrace = tr;
    this.corners = cornersFor(laps.trackId, tr);
    this.refMetrics = this.corners.length ? cornerMetrics(tr, this.corners) : null;
    this.live = [];
    this.settled = 0; // re-measure what has been driven so far against the new reference
    this.version++;
  }

  /** Measure the corners driven so far on the lap in progress. Runs when a corner is completed, not every frame. */
  private measure() {
    this.live = [];
    if (this.refMetrics && this.settled) {
      const cur = cornerMetrics(asTrace(laps.cur, this.lapNum), this.corners);
      if (cur) this.live = compare(this.corners, laps.cur, cur, this.refMetrics, this.settled);
    }
    this.version++;
  }

  private onFinished(lastLapMs: number) {
    const done = laps.finished;
    if (!done || !this.refMetrics || !this.refTrace) return;
    const cur = cornerMetrics(asTrace(done, laps.finishedNum), this.corners);
    if (!cur) return;
    const results = compare(this.corners, done, cur, this.refMetrics);
    if (!results.length) return; // nothing was recorded for this lap
    this.lastLap = {
      num: laps.finishedNum,
      complete: results.length === this.corners.length,
      timeMs: lastLapMs,
      invalid: this.invalid,
      deltaMs: lastLapMs > 0 && this.refTrace.timeMs > 0 ? lastLapMs - this.refTrace.timeMs : null,
      results,
    };
    this.version++;
  }

  /** The corner to prepare for: the first whose exit is still ahead, wrapping to T1 after the last. */
  upcoming(dist: number, trackLength: number): { corner: Corner; toEntry: number; inside: boolean } | null {
    if (!this.corners.length || dist < 0) return null;
    const c = this.corners.find((x) => x.exit > dist);
    if (c) return { corner: c, toEntry: c.entry - dist, inside: dist >= c.entry };
    const first = this.corners[0];
    return { corner: first, toEntry: trackLength - dist + first.entry, inside: false };
  }
}

export const trial = new Trial();

// ---- helpers shared with the view

/** Delta (s) at a bin, looking back a few bins for a sample both laps have. */
function deltaAtBin(b: number): number | null {
  for (let i = b; i >= Math.max(0, b - 6); i--) {
    const a = laps.cur.time[i], r = laps.ref.time[i];
    if (a != null && r != null) return (a - r) / 1000;
  }
  return null;
}

/** How the delta changed over the last ~100 m, in s. Negative = gaining on the reference. */
export function deltaTrend(): number | null {
  if (laps.dist < 0) return null;
  const b = Math.floor(laps.dist / BIN_M);
  const span = Math.round(100 / BIN_M);
  if (b < span) return null;
  const now = deltaAtBin(b), then = deltaAtBin(b - span);
  return now == null || then == null ? null : now - then;
}

/** Plain-language reasons behind a corner delta. */
export function why(r: CornerResult): string {
  const p: string[] = [];
  if (r.dBrake != null && Math.abs(r.dBrake) >= 4) p.push(`braked ${Math.round(Math.abs(r.dBrake))} m ${r.dBrake > 0 ? 'earlier' : 'later'}`);
  if (Math.abs(r.dMin) >= 2) p.push(`apex ${r.dMin > 0 ? '+' : '−'}${Math.round(Math.abs(r.dMin))} km/h`);
  if (r.dPickup != null && Math.abs(r.dPickup) >= 5) p.push(`throttle ${Math.round(Math.abs(r.dPickup))} m ${r.dPickup > 0 ? 'later' : 'earlier'}`);
  return p.join(' · ');
}
