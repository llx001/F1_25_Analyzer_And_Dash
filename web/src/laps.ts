// Live lap traces, kept outside React. The current lap is recorded here from the snapshot
// stream (no round trip). The reference lap is any stored lap, fetched from the server,
// picked with the reference selector. Samples are binned by lap distance (BIN_M metres)
// so both laps share an x-axis. Also builds the track outline from every car's position.
import type { LapTrace, Snapshot } from '../../shared/types';
import { BIN_M, binCount } from '../../shared/constants';
import { expandOutline } from '../../shared/outline';
import { reloadTrack } from './api';

export const CHANNELS = ['speed', 'throttle', 'brake', 'gear', 'rpm', 'steer', 'time'] as const;
export type Channel = (typeof CHANNELS)[number];
export type Trace = Record<Channel, (number | null)[]>;

const emptyTrace = (n: number): Trace =>
  Object.fromEntries(CHANNELS.map((c) => [c, new Array(n).fill(null)])) as Trace;

class Laps {
  version = 0;
  key = '';
  n = 0;
  trackLength = 0;
  trackId = -1;
  x: number[] = [];
  cur: Trace = emptyTrace(0);
  ref: Trace = emptyTrace(0);
  refLabel = '';
  /** The reference lap as stored (all channels), or null while it is loading or when following the last lap. */
  refFull: LapTrace | null = null;
  /** The lap that just ended, as recorded live. finishedSeq bumps each time a lap ends. */
  finished: Trace | null = null;
  finishedNum = 0;
  finishedSeq = 0;
  /** When true the finished lap becomes the reference immediately (server copy replaces it ~1s later). */
  followLastLap = true;
  lapNum = -1;
  dist = 0; // player lap distance (m)
  outline: ([number, number] | null)[] = [];
  outlineFilled = 0;
  /** The track database already has the outline: no need to keep a copy in localStorage. */
  private serverOutline = false;
  private lastSave = 0;

  private init(n: number, trackId: number) {
    this.n = n;
    this.x = Array.from({ length: n }, (_, i) => i * BIN_M);
    this.cur = emptyTrace(n);
    this.ref = emptyTrace(n);
    this.refLabel = '';
    this.refFull = null;
    this.finished = null;
    this.lapNum = -1;
    this.trackId = trackId;
    // The server's outline (track database) wins. Until it arrives, or if the server has none yet, use the copy in
    // localStorage and whatever the cars draw as they drive.
    this.outline = this.loadOutline(trackId, n);
    this.outlineFilled = this.outline.filter(Boolean).length;
    this.serverOutline = false;
    const key = this.key;
    reloadTrack(trackId).then((t) => {
      if (key !== this.key || !t.outline?.length) return;
      this.outline = expandOutline(t.outline, n, BIN_M);
      this.outlineFilled = n;
      this.serverOutline = true;
      this.version++;
    }).catch(() => { /* server unreachable: keep the local outline */ });
  }

  ingest(s: Snapshot) {
    const t = s.player.telemetry, l = s.player.lap, sess = s.session;
    if (!sess || !sess.trackLength) return;
    const n = binCount(sess.trackLength);
    const key = `${s.sessionUID}:${sess.trackId}:${sess.trackLength}`;
    if (key !== this.key) {
      this.key = key;
      this.trackLength = sess.trackLength;
      this.init(n, sess.trackId);
    }

    // Track outline: every car on track (not in pit lane) contributes.
    for (const c of s.cars) {
      if (c.pitStatus !== 0 || c.lapDistance < 0 || (c.x === 0 && c.z === 0)) continue;
      const b = Math.floor(c.lapDistance / BIN_M);
      if (b < n && !this.outline[b]) { this.outline[b] = [c.x, c.z]; this.outlineFilled++; }
    }
    if (!this.serverOutline && this.outlineFilled > n * 0.9 && Date.now() - this.lastSave > 10000) this.saveOutline();

    if (!t || !l) return;
    if (l.currentLapNum !== this.lapNum) {
      if (this.lapNum !== -1) {
        this.finished = this.cur;
        this.finishedNum = this.lapNum;
        this.finishedSeq++;
      }
      if (this.followLastLap && this.lapNum !== -1 && l.currentLapNum === this.lapNum + 1) {
        this.ref = this.cur;
        this.refFull = null; // the stored copy replaces it in about a second
        this.refLabel = `Lap ${this.lapNum}`;
      }
      this.cur = emptyTrace(n);
      this.lapNum = l.currentLapNum;
    }
    this.dist = l.lapDistance;
    if (l.lapDistance < 0) return;
    const b = Math.floor(l.lapDistance / BIN_M);
    if (b >= n) return;
    const c = this.cur;
    c.speed[b] = t.speed;
    c.throttle[b] = t.throttle * 100;
    c.brake[b] = t.brake * 100;
    c.gear[b] = t.gear;
    c.rpm[b] = t.engineRPM;
    c.steer[b] = t.steer * 100;
    c.time[b] = l.currentLapTimeMs;
    this.version++;
  }

  /** Use a stored lap as the reference. */
  setRef(tr: LapTrace | null, label: string) {
    if (!tr || tr.n !== this.n) { this.ref = emptyTrace(this.n); this.refLabel = ''; this.refFull = null; }
    else {
      this.refFull = tr;
      this.ref = Object.fromEntries(CHANNELS.map((c) => [c, tr.ch[c]])) as Trace;
      this.refLabel = label;
    }
    this.version++;
  }

  /** Live delta (s) vs reference lap at the player's current position. */
  liveDelta(): number | null {
    if (this.dist < 0 || !this.n) return null;
    const b = Math.floor(this.dist / BIN_M);
    for (let i = b; i >= Math.max(0, b - 20); i--) {
      const a = this.cur.time[i], r = this.ref.time[i];
      if (a != null && r != null) return (a - r) / 1000;
    }
    return null;
  }

  deltaSeries(): (number | null)[] {
    const out = new Array(this.n).fill(null);
    for (let i = 0; i < this.n; i++) {
      const a = this.cur.time[i], r = this.ref.time[i];
      if (a != null && r != null) out[i] = (a - r) / 1000;
    }
    return out;
  }

  private loadOutline(trackId: number, n: number): ([number, number] | null)[] {
    try {
      const raw = localStorage.getItem(`outline:${trackId}`);
      const arr = raw ? (JSON.parse(raw) as ([number, number] | null)[]) : null;
      if (arr && arr.length === n) return arr;
    } catch { /* ignore */ }
    return new Array(n).fill(null);
  }

  private saveOutline() {
    this.lastSave = Date.now();
    try { localStorage.setItem(`outline:${this.trackId}`, JSON.stringify(this.outline)); } catch { /* ignore */ }
  }
}

export const laps = new Laps();
