// Aggregates decoded packets into one live state and builds snapshots for clients.
import type {
  CarDamage, CarMotion, CarStatus, CarSummary, CarTelemetry, GameEvent, LapData, Participant, SessionInfo,
  SessionMeta, Snapshot,
} from '../shared/types.ts';
import { History } from './history.ts';
import {
  NUM_CARS, PacketId, parseCarDamage, parseCarStatus, parseCarTelemetry, parseEvent, parseHeader, parseLapData,
  parseMotion, parseParticipants, parseSession, parseSessionHistory,
} from './parser.ts';

const ERS_MAX_J = 4e6; // full ERS store
const IGNORED_EVENTS = new Set(['BUTN', 'SPTP']); // too chatty
const RACE_SESSIONS = new Set([15, 16, 17]);

/**
 * Human drivers whose online names are hidden arrive as the literal name "Player" (the game does
 * this in telemetry even though it shows gamertags on screen). Add the race number so they can
 * be told apart.
 */
function displayName(p: Participant): Participant {
  return !p.name || p.name === 'Player' ? { ...p, name: `Player #${p.raceNumber}` } : p;
}

export class TelemetryState {
  packetFormat = 0;
  sessionUID = '';
  sessionTime = 0;
  playerIdx = 0;
  session: SessionInfo | null = null;
  participants: Participant[] = [];
  numActiveCars = 0;
  telemetry: CarTelemetry[] = [];
  motion: CarMotion[] = [];
  lap: LapData[] = [];
  status: CarStatus[] = [];
  damage: CarDamage[] = [];
  bestLapTimeMs = 0;
  lastPacketAt = 0;

  private prevLapNum = 0;
  private prevLapInvalid = 0;
  private packetTimes: number[] = [];
  private warnedFormat = false;
  readonly history: History;

  constructor(onLapsChanged: (meta: SessionMeta | null) => void, onSessionsChanged: () => void) {
    this.history = new History(onLapsChanged, onSessionsChanged);
  }

  private reset() {
    this.session = null;
    this.participants = [];
    this.telemetry = []; this.motion = []; this.lap = []; this.status = []; this.damage = [];
    this.bestLapTimeMs = 0; this.prevLapNum = 0; this.prevLapInvalid = 0;
  }

  /** Feed one raw UDP datagram. Returns a game event if the packet produced one. */
  ingest(buf: Buffer): GameEvent | null {
    const h = parseHeader(buf);
    if (!h) return null;
    if (h.packetFormat !== 2025 && !this.warnedFormat) {
      console.warn(`[udp] packetFormat=${h.packetFormat}; parser targets 2025. Set UDP Format to 2025 in game settings.`);
      this.warnedFormat = true;
    }
    if (h.sessionUID !== this.sessionUID && h.sessionUID !== '0') {
      if (this.sessionUID) console.log(`[udp] new session ${h.sessionUID}`);
      // Close the old one now, not when the new Session packet arrives, so no sample of the new session lands in it.
      this.history.close(this.lastPacketAt || Date.now());
      this.reset();
      this.sessionUID = h.sessionUID;
    }
    const now = Date.now();
    this.lastPacketAt = now;
    this.packetTimes.push(now);
    this.packetFormat = h.packetFormat;
    this.sessionTime = h.sessionTime;
    if (h.playerCarIndex < NUM_CARS) this.playerIdx = h.playerCarIndex;

    try {
      switch (h.packetId) {
        case PacketId.Motion: this.motion = parseMotion(buf); break;
        case PacketId.Session:
          this.session = parseSession(buf);
          this.history.begin(this.sessionUID, this.session);
          break;
        case PacketId.LapData: {
          const prev = this.lap;
          this.lap = parseLapData(buf);
          this.detectCompletedLaps(prev);
          this.detectSectorStarts(prev);
          this.trackBestLap();
          break;
        }
        case PacketId.Participants: {
          const p = parseParticipants(buf);
          this.participants = p.list.map(displayName); this.numActiveCars = p.numActiveCars;
          this.history.setParticipants(this.participants, this.playerIdx);
          break;
        }
        case PacketId.CarTelemetry:
          this.telemetry = parseCarTelemetry(buf);
          this.sampleTraces();
          break;
        case PacketId.SessionHistory: {
          const sh = parseSessionHistory(buf);
          if (sh.carIdx < NUM_CARS) this.history.mergeHistory(sh.carIdx, sh.laps);
          break;
        }
        case PacketId.CarStatus: this.status = parseCarStatus(buf); break;
        case PacketId.CarDamage: this.damage = parseCarDamage(buf); break;
        case PacketId.Event: {
          const e = parseEvent(buf);
          if (e.code === 'SEND') this.history.endSoon();
          return this.formatEvent(e);
        }
      }
    } catch (err) {
      console.error(`[udp] failed to parse packet id=${h.packetId} len=${buf.length}:`, (err as Error).message);
    }
    return null;
  }

  private detectCompletedLaps(prev: LapData[]) {
    for (let c = 0; c < NUM_CARS; c++) {
      const a = prev[c], b = this.lap[c];
      if (!a || !b || b.currentLapNum !== a.currentLapNum + 1) continue;
      const timeMs = b.lastLapTimeMs;
      const s1 = a.sector1Ms, s2 = a.sector2Ms;
      const p = this.participants[c];
      const player = c === this.playerIdx;
      const st = this.status[c], dmg = this.damage[c];
      this.history.lapCompleted(
        c,
        {
          lap: a.currentLapNum, timeMs, s1, s2, s3: s1 && s2 && timeMs ? timeMs - s1 - s2 : 0, valid: !a.currentLapInvalid,
          // strategy columns: what the car was running as it crossed the line
          tyreVisual: st?.visualTyreCompound, tyreAge: st?.tyresAgeLaps, position: a.carPosition,
          pitted: a.pitStatus > 0 || b.pitStatus > 0 || b.numPitStops > a.numPitStops,
          ...(player && st ? { fuelEnd: st.fuelInTank } : {}),
          ...(player && dmg ? { wearAvg: dmg.tyresWear.reduce((x, y) => x + y, 0) / 4 } : {}),
        },
        p?.name ?? '', p?.teamId ?? 255, player,
      );
    }
  }

  /** Where the player's sector 2 and 3 start, for the track database (only the first sighting is kept). */
  private detectSectorStarts(prev: LapData[]) {
    const a = prev[this.playerIdx], b = this.lap[this.playerIdx];
    if (!a || !b || a.currentLapNum !== b.currentLapNum || b.pitStatus !== 0) return;
    if (a.sector === 0 && b.sector === 1) this.history.sectorStart(2, b.lapDistance);
    else if (a.sector === 1 && b.sector === 2) this.history.sectorStart(3, b.lapDistance);
  }

  private sampleTraces() {
    for (let c = 0; c < NUM_CARS; c++) {
      const t = this.telemetry[c], l = this.lap[c], m = this.motion[c];
      const st = this.status[c];
      if (!t || !l || !m || l.pitStatus !== 0) continue;
      // Active cars, plus anything actually moving (time trial ghosts report as inactive)
      if (l.resultStatus < 2 && !(t.speed > 0 && l.lapDistance > 0)) continue;
      this.history.sample(c, {
        lapNum: l.currentLapNum, lapDistance: l.lapDistance, time: l.currentLapTimeMs,
        speed: t.speed, throttle: t.throttle * 100, brake: t.brake * 100, steer: t.steer * 100,
        gear: t.gear, rpm: t.engineRPM, x: m.x, z: m.z,
        gLat: m.gLat, gLong: m.gLong, drs: t.drs, invalid: l.currentLapInvalid ? 1 : 0,
        ers: st ? (st.ersStoreEnergy / ERS_MAX_J) * 100 : NaN,
      });
    }
  }

  private trackBestLap() {
    const l = this.lap[this.playerIdx];
    if (!l) return;
    if (this.prevLapNum && l.currentLapNum === this.prevLapNum + 1 && l.lastLapTimeMs > 0 && !this.prevLapInvalid) {
      if (!this.bestLapTimeMs || l.lastLapTimeMs < this.bestLapTimeMs) this.bestLapTimeMs = l.lastLapTimeMs;
    }
    this.prevLapNum = l.currentLapNum;
    this.prevLapInvalid = l.currentLapInvalid;
  }

  private name(idx?: number) {
    if (idx === undefined) return '?';
    return this.participants[idx]?.name || `Car ${idx}`;
  }

  private formatEvent(e: ReturnType<typeof parseEvent>): GameEvent | null {
    if (IGNORED_EVENTS.has(e.code)) return null;
    // Overtakes are noise outside races (quali/practice out-laps), and in a race only matter when they involve you.
    if (e.code === 'OVTK') {
      const race = RACE_SESSIONS.has(this.session?.sessionType ?? -1);
      if (!race || (e.vehicleIdx !== this.playerIdx && e.otherIdx !== this.playerIdx)) return null;
    }
    const n = this.name(e.vehicleIdx), o = this.name(e.otherIdx);
    const texts: Record<string, string> = {
      SSTA: 'Session started', SEND: 'Session ended', DRSE: 'DRS enabled', DRSD: 'DRS disabled',
      CHQF: 'Chequered flag', LGOT: 'Lights out!', FLBK: 'Flashback', RDFL: 'Red flag', SCAR: 'Safety car',
      STLG: 'Start lights', FTLP: `Fastest lap: ${n}${e.lapTime ? ` (${e.lapTime.toFixed(3)}s)` : ''}`,
      RTMT: `Retired: ${n}`, TMPT: 'Teammate in pits', RCWN: `Race winner: ${n}`, PENA: `Penalty: ${n}`,
      DTSV: `Drive-through served: ${n}`, SGSV: `Stop-go served: ${n}`, OVTK: `${n} overtakes ${o}`,
      COLL: `Collision: ${n} / ${o}`,
    };
    return { type: 'event', t: Date.now(), code: e.code, text: texts[e.code] ?? e.code };
  }

  private playerBestMs() {
    const c = this.history.meta?.cars.find((x) => x.idx === this.playerIdx);
    return c?.laps.find((l) => l.lap === c.bestLap)?.timeMs ?? 0;
  }

  snapshot(): Snapshot {
    const now = Date.now();
    while (this.packetTimes.length && this.packetTimes[0] < now - 1000) this.packetTimes.shift();
    const i = this.playerIdx;
    const n = this.numActiveCars || this.lap.filter((l) => l.resultStatus >= 2).length;

    const cars: CarSummary[] = [];
    for (let c = 0; c < NUM_CARS; c++) {
      const l = this.lap[c];
      if (!l || l.resultStatus < 2 || (n && cars.length >= n && c >= n)) continue;
      const p = this.participants[c];
      const m = this.motion[c];
      const s = this.status[c];
      cars.push({
        idx: c, name: p?.name || `Car ${c + 1}`, teamId: p?.teamId ?? 255, raceNumber: p?.raceNumber ?? 0,
        position: l.carPosition, lapNum: l.currentLapNum, lapDistance: l.lapDistance,
        x: m?.x ?? 0, z: m?.z ?? 0, lastLapTimeMs: l.lastLapTimeMs, deltaToLeaderMs: l.deltaToLeaderMs, deltaToCarInFrontMs: l.deltaToCarInFrontMs,
        pitStatus: l.pitStatus, tyre: s?.visualTyreCompound ?? 0, tyreAge: s?.tyresAgeLaps ?? 0,
        isPlayer: c === i, resultStatus: l.resultStatus,
      });
    }
    cars.sort((a, b) => a.position - b.position);

    return {
      type: 'snapshot', t: now, live: now - this.lastPacketAt < 2000, packetsPerSec: this.packetTimes.length,
      packetFormat: this.packetFormat, sessionUID: this.sessionUID, sessionTime: this.sessionTime,
      playerIdx: i, session: this.session,
      player: {
        telemetry: this.telemetry[i] ?? null, motion: this.motion[i] ?? null, lap: this.lap[i] ?? null,
        status: this.status[i] ?? null, damage: this.damage[i] ?? null,
        bestLapTimeMs: this.playerBestMs() || this.bestLapTimeMs,
      },
      cars,
    };
  }
}
