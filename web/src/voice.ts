// Voice engineer: short spoken calls about laps, sectors, gaps, flags, the car and corners.
//
// Every browser runs the same detection on the snapshot stream and keeps a log of the calls, but only
// a device where "Speak on this device" is switched on actually talks (setting kept per device in
// localStorage, off by default). Typical setup: the laptop shows the dashboards silently, the game PC
// opens the same app in a small window with voice on, so the calls come through its speakers/headset.
//
// Runs from the WebSocket handler (not from React), so it keeps working in a window that isn't focused.
import { useSyncExternalStore } from 'react';
import type { GameEvent, LapRecord, SessionMeta, Snapshot } from '../../shared/types';
import { ERS_MAX_J } from '../../shared/constants';
import { race } from './race';
import { trial, why, type CornerResult } from './trial';
import { targetOf } from './target';

export const CATEGORIES = {
  laps: { label: 'Lap times', example: '“Lap 12, 1 23.4, plus .31.” Against your best, or in races against the target pace. Personal bests, invalid laps, final lap.' },
  sectors: { label: 'Sectors', example: '“Purple sector 2.” “Personal best sector 1.”' },
  gaps: { label: 'Race updates', example: '“P5, gap ahead 1.4, closing .2, behind 2.1” every half lap. Position changes, DRS range, cars ahead/behind pitting, car behind closing, laps to go.' },
  flags: { label: 'Flags and race control', example: '“Yellow flag.” “Safety car.” “Penalty, 5 seconds.” “Chequered flag.”' },
  car: { label: 'Car', example: '“Tyres 40 percent, front left, about 9 laps to 70.” “Fuel plus .6 laps.” “Battery low.” “Floor damage, 20 percent.”' },
  corners: { label: 'Corner coaching', example: '“Turn 4, lost .18, braked 8 m earlier.” Only when 0.1 s or more vs the reference. In races: see below.' },
} as const;
export type Category = keyof typeof CATEGORIES;

export interface VoiceSettings {
  enabled: boolean;
  volume: number; // 0..1
  rate: number; // 0.5..2
  voice: string; // voiceURI, '' = browser default
  cats: Record<Category, boolean>;
  /** Corner coaching in races: one summary per lap (default), after every corner, or never. */
  raceCorners: 'summary' | 'live' | 'off';
}

export interface Call { id: number; t: number; text: string; cat: Category; spoken: boolean; }

const KEY = 'voice';
const DEFAULTS: VoiceSettings = {
  enabled: false, volume: 1, rate: 1.1, voice: '', raceCorners: 'summary',
  cats: { laps: true, sectors: true, gaps: true, flags: true, car: true, corners: true },
};
const RACE = new Set([15, 16, 17]);
const STALE_MS = 6000; // calls not spoken within this time are dropped
const CORNER_MIN_MS = 100;
const RACE_CORNER_MIN_MS = 150; // races: only clear losses are worth a call
const WEAR_DONE = 70; // % at which a tyre is done (as on the Strategy screen)
const WHEEL = ['rear left', 'rear right', 'front left', 'front right'];
const PRIORITY: Record<Category, number> = { flags: 3, gaps: 2, car: 2, laps: 1, sectors: 1, corners: 0 };

// ---- spoken number formats
/** 83456 ms → "1 23.4" (read as "one twenty-three point four"). */
export function sayLap(ms: number): string {
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  const ss = s.toFixed(1);
  return m ? `${m} ${s < 10 ? 'oh ' : ''}${ss}` : ss;
}
/** 0.312 → "plus .31", -1.23 → "minus 1.2". */
export function sayDelta(sec: number): string {
  const a = Math.abs(sec);
  const v = a < 1 ? a.toFixed(2).replace(/^0/, '') : a.toFixed(1);
  return `${sec < 0 ? 'minus' : 'plus'} ${v}`;
}
const sayGap = (ms: number) => { const s = ms / 1000; return s < 1 ? s.toFixed(2).replace(/^0/, '') : s.toFixed(1); };

function load(): VoiceSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<VoiceSettings> | null;
    return v ? { ...DEFAULTS, ...v, cats: { ...DEFAULTS.cats, ...v.cats } } : DEFAULTS;
  } catch { return DEFAULTS; }
}

class Voice {
  settings = load();
  log: Call[] = [];
  /** The browser allows speech only after the user interacted with the page. */
  unlocked = typeof navigator !== 'undefined' && !!(navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive;
  readonly supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  private listeners = new Set<() => void>();
  private queue: (Call & { prio: number })[] = [];
  private seq = 0;
  private recent = new Map<string, number>(); // dedupe key → time
  private snapRev = 0;

  // detection state
  private uid = '';
  private lapNum = -1;
  private sector = -1;
  private invalid = false;
  private flag = 0;
  private sc = 0;
  private penalties = 0;
  private position = 0;
  private positionSince = 0;
  private positionSaid = 0;
  private aheadClose = false;
  private behindClose = false;
  private wearSaid = 0;
  private wing = 0;
  private dmg = new Map<string, number>();
  private midLap = -1;
  private cornerCount = 0;
  private prevBest = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      this.emit();
      this.pump();
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  }

  // ---- React glue
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getRev = () => this.snapRev;
  private emit() { this.snapRev++; this.listeners.forEach((f) => f()); }

  update(p: Partial<VoiceSettings>) {
    this.settings = { ...this.settings, ...p, cats: { ...this.settings.cats, ...p.cats } };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    if (!this.settings.enabled && this.supported) { speechSynthesis.cancel(); this.queue = []; }
    this.emit();
  }

  /** Speak right away, ignoring categories (test button). */
  test(text = 'Radio check. Lap 7, 1 23.4, plus .21. Car ahead in DRS range.') {
    this.unlocked = true;
    this.speakNow(text);
  }

  // ---- output
  private say(cat: Category, text: string, dedupeKey?: string, dedupeMs = 8000) {
    if (!this.settings.cats[cat]) return;
    const now = Date.now();
    if (dedupeKey) {
      const last = this.recent.get(dedupeKey);
      if (last && now - last < dedupeMs) return;
      this.recent.set(dedupeKey, now);
    }
    const call = { id: ++this.seq, t: now, text, cat, spoken: false, prio: PRIORITY[cat] };
    this.log = [call, ...this.log].slice(0, 60);
    this.emit();
    if (!this.settings.enabled || !this.supported) return;
    // Flags cut in: anything less urgent that is playing or waiting goes.
    if (call.prio >= 3 && speechSynthesis.speaking) { speechSynthesis.cancel(); this.queue = this.queue.filter((q) => q.prio >= 3); }
    this.queue.push(call);
    this.queue.sort((a, b) => b.prio - a.prio || a.t - b.t);
    this.queue = this.queue.slice(0, 4);
    this.pump();
  }

  private pump() {
    if (!this.supported || !this.unlocked || !this.settings.enabled || speechSynthesis.speaking || speechSynthesis.pending) return;
    const now = Date.now();
    this.queue = this.queue.filter((q) => now - q.t < STALE_MS);
    const next = this.queue.shift();
    if (!next) return;
    next.spoken = true;
    this.emit();
    this.speakNow(next.text, () => this.pump());
  }

  private speakNow(text: string, done?: () => void) {
    if (!this.supported) return;
    const u = new SpeechSynthesisUtterance(text);
    u.volume = this.settings.volume;
    u.rate = this.settings.rate;
    const v = this.settings.voice && speechSynthesis.getVoices().find((x) => x.voiceURI === this.settings.voice);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
    u.onend = () => done?.();
    u.onerror = () => done?.();
    speechSynthesis.speak(u);
  }

  // ---- detection
  ingest(s: Snapshot, meta: SessionMeta | null) {
    const l = s.player.lap, st = s.player.status, d = s.player.damage, sess = s.session;
    if (!l || !sess) return;
    if (s.sessionUID !== this.uid) {
      // Opened mid-session: take the current state as known, so nothing old gets announced.
      this.reset(s.sessionUID);
      this.lapNum = l.currentLapNum; this.sector = l.sector; this.penalties = l.penalties;
      this.flag = st?.vehicleFiaFlags ?? 0; this.sc = sess.safetyCarStatus; this.invalid = !!l.currentLapInvalid;
      if (d) { this.wearSaid = wearStep(Math.max(...d.tyresWear)); this.wing = Math.max(d.frontLeftWingDamage, d.frontRightWingDamage); parts(d).forEach(([k, v]) => this.dmg.set(k, v)); }
      this.midLap = l.currentLapNum;
      this.prevBest = s.player.bestLapTimeMs;
      return;
    }
    if (sess.gamePaused) return;
    const isRace = RACE.has(sess.sessionType);
    const me = s.cars.find((c) => c.isPlayer);

    // flags and safety car
    const flag = st?.vehicleFiaFlags ?? 0;
    if (flag !== this.flag) {
      if (flag === 3) this.say('flags', 'Yellow flag', 'yellow', 5000);
      else if (flag === 2) this.say('flags', 'Blue flag, let them by', 'blue', 15000);
      else if (flag === 4) this.say('flags', 'Red flag', 'red', 5000);
      else if (flag === 1 && this.flag === 3) this.say('flags', 'Green, track clear', 'green', 5000);
      this.flag = flag;
    }
    if (sess.safetyCarStatus !== this.sc) {
      const sc = sess.safetyCarStatus;
      if (sc === 1) this.say('flags', 'Safety car, safety car', 'sc');
      else if (sc === 2) this.say('flags', 'Virtual safety car', 'vsc');
      else if (sc === 0 && this.sc > 0 && this.sc < 3) this.say('flags', this.sc === 1 ? 'Safety car in this lap' : 'V S C ending', 'scend');
      this.sc = sc;
    }
    if (l.penalties > this.penalties) this.say('flags', `Penalty, ${l.penalties - this.penalties} seconds. Total ${l.penalties}`);
    this.penalties = l.penalties;

    // invalid lap (worth knowing straight away in quali)
    if (l.currentLapInvalid && !this.invalid && !isRace && l.lapDistance > 0) this.say('laps', 'Lap invalid', `inv${l.currentLapNum}`, 60000);
    this.invalid = !!l.currentLapInvalid;

    // sectors 1 and 2 (sector 3 comes with the lap)
    if (l.currentLapNum === this.lapNum && l.sector !== this.sector && l.sector > this.sector && !l.currentLapInvalid) {
      if (l.sector === 1) this.sectorCall(meta, 0, l.sector1Ms, isRace);
      if (l.sector === 2) this.sectorCall(meta, 1, l.sector2Ms, isRace);
    }
    this.sector = l.sector;

    // lap complete
    if (l.currentLapNum !== this.lapNum) {
      if (l.currentLapNum === this.lapNum + 1 && l.lastLapTimeMs > 0) this.lapCall(s, meta, isRace);
      this.lapNum = l.currentLapNum;
      this.invalid = false;
      this.cornerCount = 0;
      const total = sess.totalLaps;
      if (isRace && total > 1 && l.currentLapNum === total) this.say('laps', 'Final lap', `final${s.sessionUID}`, 600000);
      else if (isRace && total > 1) {
        const left = total - l.currentLapNum + 1;
        if ([20, 15, 10, 5, 3, 2].includes(left)) this.say('gaps', `${left} laps to go`, `left${left}`, 600000);
      }
    }

    // position and gaps (races)
    if (isRace && me && l.pitStatus === 0) {
      const now = Date.now();
      if (me.position !== this.position) { this.position = me.position; this.positionSince = now; }
      else if (this.positionSaid !== me.position && this.positionSaid !== 0 && now - this.positionSince > 3000) {
        this.say('gaps', `P${me.position}`, `pos${me.position}`, 10000);
        this.positionSaid = me.position;
      } else if (this.positionSaid === 0) this.positionSaid = me.position;

      const a = race.ahead, b = race.behind;
      if (a) {
        if (!this.aheadClose && a.gapMs > 0 && a.gapMs < 1000) { this.aheadClose = true; this.say('gaps', 'Car ahead in DRS range', `drsA${a.car.idx}`, 30000); }
        else if (this.aheadClose && a.gapMs > 1300) this.aheadClose = false;
      }
      if (b) {
        if (!this.behindClose && b.gapMs > 0 && b.gapMs < 1000) { this.behindClose = true; this.say('gaps', `${b.car.name} within a second behind`, `drsB${b.car.idx}`, 30000); }
        else if (this.behindClose && b.gapMs > 1300) this.behindClose = false;
      }

      // rivals pitting
      if (a?.car.pitStatus === 1) this.say('gaps', `${a.car.name} ahead is pitting`, `pitA${a.car.idx}:${l.currentLapNum}`, 120000);
      if (b?.car.pitStatus === 1) this.say('gaps', `${b.car.name} behind is pitting`, `pitB${b.car.idx}:${l.currentLapNum}`, 120000);

      // half-lap gap update (the lap call gives the other one at the line)
      if (l.currentLapNum > 1 && this.midLap !== l.currentLapNum && sess.trackLength > 0 && l.lapDistance >= sess.trackLength / 2) {
        this.midLap = l.currentLapNum;
        const g = gapText(me.position, a, b);
        if (g) this.say('gaps', g);
      }
    }

    // battery (races): once in a while, not every time you deploy
    if (isRace && st && st.ersStoreEnergy / ERS_MAX_J < 0.1 && l.pitStatus === 0) this.say('car', 'Battery low', 'ers', 180000);

    // car: tyre wear and wing damage
    if (d) {
      const wear = Math.max(...d.tyresWear);
      const step = wearStep(wear);
      if (step > this.wearSaid) {
        const worst = WHEEL[d.tyresWear.indexOf(wear)];
        const rate = wearRate(meta?.cars.find((c) => c.isPlayer)?.laps ?? []);
        const left = rate && wear < WEAR_DONE ? Math.round((WEAR_DONE - wear) / rate) : null;
        this.say('car', wear >= WEAR_DONE
          ? `Tyres ${Math.round(wear)} percent, ${worst}. They're done, consider boxing`
          : `Tyres ${step} percent, ${worst}${left != null ? `, about ${left} laps to ${WEAR_DONE}` : ''}`);
      }
      if (step > this.wearSaid || wear < 10) this.wearSaid = step; // resets after a pit stop
      const wing = Math.max(d.frontLeftWingDamage, d.frontRightWingDamage);
      if (wing >= this.wing + 10) this.say('car', `Front wing damage, ${wing} percent`, 'wing', 5000);
      if (wing >= this.wing + 10 || wing < this.wing) this.wing = wing;
      for (const [k, v] of parts(d)) {
        const was = this.dmg.get(k) ?? 0;
        if (v >= was + 10) { this.say('car', `${k} damage, ${v} percent`, `dmg${k}`, 5000); this.dmg.set(k, v); }
        else if (v < was) this.dmg.set(k, v); // repaired
      }
    }

    // corners driven on this lap vs the reference
    // In races only with "every corner" picked, and then only clear losses; otherwise the lap call summarises.
    if (trial.live.length > this.cornerCount) {
      const r = trial.live.at(-1)!;
      this.cornerCount = trial.live.length;
      const live = !isRace || this.settings.raceCorners === 'live';
      if (live && (isRace ? r.dTimeMs >= RACE_CORNER_MIN_MS : Math.abs(r.dTimeMs) >= CORNER_MIN_MS)) {
        this.say('corners', `${r.corner.name.replace(/^T/, 'Turn ')}, ${r.dTimeMs > 0 ? 'lost' : 'gained'} ${sayGap(Math.abs(r.dTimeMs))}${reason(r)}`);
      }
    }

    // Keep the best lap up to date between laps (after the lap call, which compares with the previous best).
    const b = s.player.bestLapTimeMs;
    if (b > 0 && (!this.prevBest || b < this.prevBest)) this.prevBest = b;
  }

  /** Game events relayed by the server. */
  onEvent(e: GameEvent) {
    if (e.code === 'CHQF') this.say('flags', 'Chequered flag', 'chq', 60000);
    else if (e.code === 'RDFL') this.say('flags', 'Red flag', 'red', 5000);
    else if (e.code === 'LGOT') this.say('flags', 'Lights out, go go go', 'lgot', 60000);
  }

  private sectorCall(meta: SessionMeta | null, i: number, ms: number, isRace: boolean) {
    if (!meta || ms <= 0) return;
    const k = (['s1', 's2', 's3'] as const)[i];
    const best = (laps: { valid: boolean; s1: number; s2: number; s3: number }[]) =>
      Math.min(...laps.filter((r) => r.valid && r[k] > 0).map((r) => r[k]), Infinity);
    const me = meta.cars.find((c) => c.isPlayer);
    const pb = best(me?.laps ?? []);
    const overall = Math.min(...meta.cars.map((c) => best(c.laps)));
    if (!isFinite(pb)) return; // first lap: nothing to compare with
    // Purple only means something with other drivers on track (a time trial has just you).
    const others = meta.cars.some((c) => !c.isPlayer && isFinite(best(c.laps)));
    if (others && ms < overall) this.say('sectors', `Purple sector ${i + 1}`);
    else if (ms < pb && !isRace) this.say('sectors', `Personal best sector ${i + 1}`); // races: purple only
  }

  private lapCall(s: Snapshot, meta: SessionMeta | null, isRace: boolean) {
    const l = s.player.lap!;
    const t = l.lastLapTimeMs, num = l.currentLapNum - 1;
    const best = this.prevBest;
    // The lap's own record (validity) may arrive a moment later; the snapshot's best tells us enough.
    const rec = meta?.cars.find((c) => c.isPlayer)?.laps.find((r) => r.lap === num);
    const invalid = rec ? !rec.valid : this.invalid;
    const parts: string[] = [];
    // In a race, judge the lap against the target pace as it was before this lap (see target.ts).
    const target = isRace && meta ? targetOf(meta.cars.find((c) => c.isPlayer)?.laps ?? [], undefined, num) : null;
    if (invalid) parts.push(`Lap ${num}, ${sayLap(t)}, invalid`);
    else if (target && !(best && t < best)) parts.push(`Lap ${num}, ${sayLap(t)}, ${sayDelta((t - target.ms) / 1000)} on target`);
    else if (!best || t < best) parts.push(best ? `Personal best! ${sayLap(t)}, ${sayDelta((t - best) / 1000)}` : `Lap ${num}, ${sayLap(t)}`);
    else parts.push(`Lap ${num}, ${sayLap(t)}, ${sayDelta((t - best) / 1000)}`);
    if (!invalid && (!best || t < best)) this.prevBest = t;
    this.say('laps', parts.join('. '));

    if (!isRace) return;
    const me = s.cars.find((c) => c.isPlayer);
    const g = me ? gapText(me.position, race.ahead, race.behind) : '';
    if (g) this.say('gaps', g);

    // corner coaching, once per lap: where the most time went
    const done = trial.lastLap;
    if (this.settings.raceCorners === 'summary' && done?.num === num) {
      const worst = done.results.reduce<CornerResult | null>((w, r) => (!w || r.dTimeMs > w.dTimeMs ? r : w), null);
      if (worst && worst.dTimeMs >= RACE_CORNER_MIN_MS) {
        this.say('corners', `Most time lost at ${worst.corner.name.replace(/^T/, 'Turn ')}, ${sayGap(worst.dTimeMs)}${reason(worst)}`);
      }
    }

    // fuel: every lap when short, otherwise every 5 laps
    const fuel = s.player.status?.fuelRemainingLaps;
    if (fuel != null) {
      if (fuel < 0) this.say('car', `Fuel minus ${Math.abs(fuel).toFixed(1)} laps. Lift and coast`, 'fuel', 30000);
      else if (fuel < 0.2) this.say('car', 'Fuel on the limit', 'fuel', 30000);
      else if (num % 5 === 0) this.say('car', `Fuel plus ${fuel.toFixed(1)} laps`, 'fuel', 30000);
    }
  }

  private reset(uid: string) {
    this.uid = uid;
    this.lapNum = -1; this.sector = -1; this.invalid = false; this.flag = 0; this.sc = 0; this.penalties = 0;
    this.position = 0; this.positionSaid = 0; this.aheadClose = this.behindClose = false;
    this.wearSaid = 0; this.wing = 0; this.cornerCount = 0; this.prevBest = 0; this.dmg.clear(); this.midLap = -1;
  }
}

export const voice = new Voice();

// ---- helpers

/** Tyre wear announcement steps: every 10% from 30%. */
const wearStep = (w: number) => (w >= 30 ? Math.floor(w / 10) * 10 : 0);

/** Mean wear added per lap over the last few laps of the stint (from the stored lap records). */
function wearRate(laps: LapRecord[]): number | null {
  const d: number[] = [];
  for (let i = laps.length - 1; i > 0 && d.length < 4; i--) {
    const a = laps[i - 1], b = laps[i];
    if (a.wearAvg == null || b.wearAvg == null || b.lap !== a.lap + 1 || a.pitted || b.pitted) continue;
    if (b.wearAvg > a.wearAvg) d.push(b.wearAvg - a.wearAvg);
  }
  return d.length ? d.reduce((x, y) => x + y, 0) / d.length : null;
}

/** Damage per part other than the front wing (announced on its own), as spoken names. */
function parts(d: NonNullable<Snapshot['player']['damage']>): [string, number][] {
  return [['Rear wing', d.rearWingDamage], ['Floor', d.floorDamage], ['Diffuser', d.diffuserDamage],
    ['Sidepod', d.sidepodDamage], ['Gearbox', d.gearBoxDamage], ['Engine', d.engineDamage]];
}

/** "P5, gap ahead 1.4, closing .2, behind 2.1, closing .3" ('' when there is no one around). */
function gapText(pos: number, a: typeof race.ahead, b: typeof race.behind): string {
  const g: string[] = [`P${pos}`];
  if (a) {
    const t = a.trendMs;
    g.push(`gap ahead ${sayGap(a.gapMs)}${t != null && Math.abs(t) >= 100 ? `, ${t < 0 ? 'closing' : 'dropping'} ${sayGap(Math.abs(t))}` : ''}`);
  } else if (b) g.push('leading');
  if (b) {
    const t = b.trendMs;
    g.push(`behind ${sayGap(b.gapMs)}${t != null && t <= -100 ? `, closing ${sayGap(-t)}` : t != null && t >= 100 ? ', dropping back' : ''}`);
  }
  return g.length > 1 ? g.join(', ') : '';
}

/** The main reason behind a corner delta, spoken: ", braked 8 metres earlier". */
function reason(r: CornerResult): string {
  const w = why(r);
  return w ? `, ${w.split(' · ')[0].replace(' m ', ' metres ').replace('km/h', 'k p h')}` : '';
}

/** Re-render when the voice settings or the call log change. */
export function useVoice() {
  useSyncExternalStore(voice.subscribe, voice.getRev);
  return voice;
}
