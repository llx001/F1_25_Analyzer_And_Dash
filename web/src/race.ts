// Gap trends for the Race dash, kept outside React and fed every snapshot (like laps.ts).
// The gap to the car ahead/behind is compared with the gap at the same point of the previous
// lap (100 m buckets), so the trend updates continuously and reads as "seconds per lap".
import type { CarSummary, Snapshot } from '../../shared/types';
import { laps } from './laps';

const BUCKET_M = 100;

interface Gap { idx: number; ms: number; }
interface Sample { ahead: Gap | null; behind: Gap | null; }

export interface RaceSide {
  car: CarSummary;
  gapMs: number;
  /** Change vs the same point last lap, ms. Negative = gap shrinking. null until a full lap with the same car. */
  trendMs: number | null;
}

class RaceTrend {
  private lapNum = -1;
  private cur = new Map<number, Sample>();
  private prev = new Map<number, Sample>();
  ahead: RaceSide | null = null;
  behind: RaceSide | null = null;
  /** Live delta (s) when the current sector began, so the running sector can show its own delta. */
  sectorStartDelta: number | null = null;
  private sectorKey = '';

  ingest(s: Snapshot) {
    const l = s.player.lap;
    const me = s.cars.find((c) => c.isPlayer);
    if (!l || !me) { this.ahead = this.behind = null; return; }
    const sk = `${l.currentLapNum}:${l.sector}`;
    if (sk !== this.sectorKey) {
      this.sectorKey = sk;
      this.sectorStartDelta = l.sector === 0 ? 0 : laps.liveDelta(); // runs after laps.ingest
    } else if (this.sectorStartDelta == null) this.sectorStartDelta = laps.liveDelta();
    if (l.currentLapNum !== this.lapNum) {
      // A new lap: the finished lap becomes the comparison. Skip gaps when we jumped laps (restart, flashback).
      this.prev = l.currentLapNum === this.lapNum + 1 ? this.cur : new Map();
      this.cur = new Map();
      this.lapNum = l.currentLapNum;
    }
    const ahead = s.cars.find((c) => c.position === me.position - 1);
    const behind = s.cars.find((c) => c.position === me.position + 1);
    const sample: Sample = {
      ahead: ahead ? { idx: ahead.idx, ms: l.deltaToCarInFrontMs } : null,
      behind: behind ? { idx: behind.idx, ms: behind.deltaToCarInFrontMs } : null,
    };
    const bucket = Math.floor(Math.max(0, l.lapDistance) / BUCKET_M);
    if (l.pitStatus === 0) this.cur.set(bucket, sample);
    const p = this.prev.get(bucket);
    const trend = (now: Gap | null, then: Gap | null | undefined) =>
      now && then && now.idx === then.idx && now.ms > 0 && then.ms > 0 ? now.ms - then.ms : null;
    this.ahead = ahead && sample.ahead ? { car: ahead, gapMs: sample.ahead.ms, trendMs: trend(sample.ahead, p?.ahead) } : null;
    this.behind = behind && sample.behind ? { car: behind, gapMs: sample.behind.ms, trendMs: trend(sample.behind, p?.behind) } : null;
  }
}

export const race = new RaceTrend();
