// F1 25 UDP packet parser (little-endian, packed structs).
// Only the packets/fields the dashboard uses are decoded; extend as needed.
// Per-car strides are derived from the packet length where possible, so small
// spec changes between game versions don't silently corrupt every field.
import type {
  CarDamage, CarMotion, CarStatus, CarTelemetry, LapData, PacketHeader, Participant, Quad, SessionInfo,
} from '../shared/types.ts';

export const HEADER_SIZE = 29;
export const NUM_CARS = 22;

export const PacketId = {
  Motion: 0, Session: 1, LapData: 2, Event: 3, Participants: 4, CarSetups: 5, CarTelemetry: 6,
  CarStatus: 7, FinalClassification: 8, LobbyInfo: 9, CarDamage: 10, SessionHistory: 11,
  TyreSets: 12, MotionEx: 13, TimeTrial: 14, LapPositions: 15,
} as const;

class Reader {
  constructor(private b: Buffer, public o = 0) {}
  at(o: number) { this.o = o; return this; }
  u8() { const v = this.b.readUInt8(this.o); this.o += 1; return v; }
  i8() { const v = this.b.readInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.b.readUInt16LE(this.o); this.o += 2; return v; }
  i16() { const v = this.b.readInt16LE(this.o); this.o += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  f32() { const v = this.b.readFloatLE(this.o); this.o += 4; return v; }
  u64() { const v = this.b.readBigUInt64LE(this.o); this.o += 8; return v; }
  quad(fn: () => number): Quad { return [fn(), fn(), fn(), fn()]; }
  str(len: number) {
    const s = this.b.toString('utf8', this.o, this.o + len);
    this.o += len;
    const nul = s.indexOf('\0');
    return nul >= 0 ? s.slice(0, nul) : s;
  }
}

export function parseHeader(b: Buffer): PacketHeader | null {
  if (b.length < HEADER_SIZE) return null;
  const r = new Reader(b);
  return {
    packetFormat: r.u16(), gameYear: r.u8(), gameMajorVersion: r.u8(), gameMinorVersion: r.u8(),
    packetVersion: r.u8(), packetId: r.u8(), sessionUID: r.u64().toString(), sessionTime: r.f32(),
    frameIdentifier: r.u32(), overallFrameIdentifier: r.u32(), playerCarIndex: r.u8(),
    secondaryPlayerCarIndex: r.u8(),
  };
}

// ---- Motion (id 0): 60 bytes per car
export function parseMotion(b: Buffer): CarMotion[] {
  const r = new Reader(b, HEADER_SIZE);
  const out: CarMotion[] = [];
  for (let i = 0; i < NUM_CARS; i++) {
    r.at(HEADER_SIZE + i * 60);
    const x = r.f32(), y = r.f32(), z = r.f32();
    r.o += 12 + 12; // velocity xyz, forward/right dir (int16 x6)
    const gLat = r.f32(), gLong = r.f32(), gVert = r.f32();
    const yaw = r.f32(), pitch = r.f32(), roll = r.f32();
    out.push({ x, y, z, gLat, gLong, gVert, yaw, pitch, roll });
  }
  return out;
}

// ---- Session (id 1): only the leading fields
export function parseSession(b: Buffer): SessionInfo {
  const r = new Reader(b, HEADER_SIZE);
  const weather = r.u8(), trackTemperature = r.i8(), airTemperature = r.i8(), totalLaps = r.u8();
  const trackLength = r.u16(), sessionType = r.u8(), trackId = r.i8();
  r.u8(); // formula
  const sessionTimeLeft = r.u16(), sessionDuration = r.u16(), pitSpeedLimit = r.u8(), gamePaused = r.u8();
  r.o += 3; // isSpectating, spectatorCarIndex, sliProNativeSupport
  r.u8(); // numMarshalZones
  r.o += 21 * 5; // marshal zones
  const safetyCarStatus = r.u8();
  return {
    weather, trackTemperature, airTemperature, totalLaps, trackLength, sessionType, trackId,
    sessionTimeLeft, sessionDuration, pitSpeedLimit, gamePaused, safetyCarStatus,
  };
}

// ---- Lap data (id 2): 57 bytes per car
export function parseLapData(b: Buffer): LapData[] {
  const stride = 57;
  const r = new Reader(b);
  const out: LapData[] = [];
  for (let i = 0; i < NUM_CARS; i++) {
    r.at(HEADER_SIZE + i * stride);
    const lastLapTimeMs = r.u32(), currentLapTimeMs = r.u32();
    const s1ms = r.u16(), s1min = r.u8(), s2ms = r.u16(), s2min = r.u8();
    const dfMs = r.u16(), dfMin = r.u8(), dlMs = r.u16(), dlMin = r.u8();
    const lapDistance = r.f32(), totalDistance = r.f32();
    r.f32(); // safetyCarDelta
    const carPosition = r.u8(), currentLapNum = r.u8(), pitStatus = r.u8(), numPitStops = r.u8();
    const sector = r.u8(), currentLapInvalid = r.u8(), penalties = r.u8();
    r.o += 4; // totalWarnings, cornerCuttingWarnings, unserved DT, unserved SG
    const gridPosition = r.u8(), driverStatus = r.u8(), resultStatus = r.u8();
    out.push({
      lastLapTimeMs, currentLapTimeMs,
      sector1Ms: s1min * 60000 + s1ms, sector2Ms: s2min * 60000 + s2ms,
      deltaToCarInFrontMs: dfMin * 60000 + dfMs, deltaToLeaderMs: dlMin * 60000 + dlMs,
      lapDistance, totalDistance, carPosition, currentLapNum, pitStatus, numPitStops, sector,
      currentLapInvalid, penalties, gridPosition, driverStatus, resultStatus,
    });
  }
  return out;
}

// ---- Event (id 3): 4-char code + union payload
export interface RawEvent { code: string; vehicleIdx?: number; otherIdx?: number; lapTime?: number; }
export function parseEvent(b: Buffer): RawEvent {
  const r = new Reader(b, HEADER_SIZE);
  const code = r.str(4);
  switch (code) {
    case 'FTLP': return { code, vehicleIdx: r.u8(), lapTime: r.f32() };
    case 'RTMT': case 'TMPT': case 'RCWN': case 'DTSV': case 'SGSV': return { code, vehicleIdx: r.u8() };
    case 'PENA': { r.o += 2; return { code, vehicleIdx: r.u8(), otherIdx: r.u8() }; }
    case 'OVTK': return { code, vehicleIdx: r.u8(), otherIdx: r.u8() };
    case 'COLL': return { code, vehicleIdx: r.u8(), otherIdx: r.u8() };
    default: return { code };
  }
}

// ---- Participants (id 4): F1 25 = 57 bytes/car (name[32]); F1 24 = 60 (name[48])
export function parseParticipants(b: Buffer): { numActiveCars: number; list: Participant[] } {
  const r = new Reader(b, HEADER_SIZE);
  const numActiveCars = r.u8();
  const stride = Math.floor((b.length - HEADER_SIZE - 1) / NUM_CARS);
  const nameLen = stride >= 60 ? 48 : 32;
  const list: Participant[] = [];
  for (let i = 0; i < NUM_CARS; i++) {
    r.at(HEADER_SIZE + 1 + i * stride);
    const aiControlled = r.u8(), driverId = r.u8();
    r.u8(); // networkId
    const teamId = r.u8();
    r.u8(); // myTeam
    const raceNumber = r.u8(), nationality = r.u8();
    const name = r.str(nameLen);
    r.at(HEADER_SIZE + 1 + i * stride + 7 + nameLen);
    const yourTelemetry = r.u8(), showOnlineNames = r.u8();
    list.push({ aiControlled, driverId, teamId, raceNumber, nationality, name, yourTelemetry, showOnlineNames });
  }
  return { numActiveCars, list };
}

// ---- Car telemetry (id 6): 60 bytes per car
export function parseCarTelemetry(b: Buffer): CarTelemetry[] {
  const r = new Reader(b);
  const out: CarTelemetry[] = [];
  for (let i = 0; i < NUM_CARS; i++) {
    r.at(HEADER_SIZE + i * 60);
    const speed = r.u16(), throttle = r.f32(), steer = r.f32(), brake = r.f32();
    const clutch = r.u8(), gear = r.i8(), engineRPM = r.u16(), drs = r.u8(), revLightsPercent = r.u8();
    r.u16(); // revLightsBitValue
    const brakesTemperature = r.quad(() => r.u16());
    const tyresSurfaceTemperature = r.quad(() => r.u8());
    const tyresInnerTemperature = r.quad(() => r.u8());
    const engineTemperature = r.u16();
    const tyresPressure = r.quad(() => r.f32());
    out.push({
      speed, throttle, steer, brake, clutch, gear, engineRPM, drs, revLightsPercent,
      brakesTemperature, tyresSurfaceTemperature, tyresInnerTemperature, engineTemperature, tyresPressure,
    });
  }
  return out;
}

// ---- Car status (id 7): 55 bytes per car
export function parseCarStatus(b: Buffer): CarStatus[] {
  const r = new Reader(b);
  const out: CarStatus[] = [];
  for (let i = 0; i < NUM_CARS; i++) {
    r.at(HEADER_SIZE + i * 55);
    const tractionControl = r.u8(), antiLockBrakes = r.u8(), fuelMix = r.u8(), frontBrakeBias = r.u8();
    const pitLimiterStatus = r.u8();
    const fuelInTank = r.f32(), fuelCapacity = r.f32(), fuelRemainingLaps = r.f32();
    const maxRPM = r.u16(), idleRPM = r.u16(), maxGears = r.u8(), drsAllowed = r.u8();
    const drsActivationDistance = r.u16();
    const actualTyreCompound = r.u8(), visualTyreCompound = r.u8(), tyresAgeLaps = r.u8();
    const vehicleFiaFlags = r.i8();
    r.f32(); r.f32(); // enginePowerICE, enginePowerMGUK
    const ersStoreEnergy = r.f32(), ersDeployMode = r.u8();
    const ersHarvestedThisLapMGUK = r.f32(), ersHarvestedThisLapMGUH = r.f32(), ersDeployedThisLap = r.f32();
    out.push({
      tractionControl, antiLockBrakes, fuelMix, frontBrakeBias, pitLimiterStatus, fuelInTank, fuelCapacity,
      fuelRemainingLaps, maxRPM, idleRPM, maxGears, drsAllowed, drsActivationDistance, actualTyreCompound,
      visualTyreCompound, tyresAgeLaps, vehicleFiaFlags, ersStoreEnergy, ersDeployMode,
      ersHarvestedThisLapMGUK, ersHarvestedThisLapMGUH, ersDeployedThisLap,
    });
  }
  return out;
}

// ---- Car damage (id 10): F1 25 = 46 bytes/car (adds tyreBlisters[4]); F1 24 = 42
export function parseCarDamage(b: Buffer): CarDamage[] {
  const r = new Reader(b);
  const stride = Math.floor((b.length - HEADER_SIZE) / NUM_CARS);
  const hasBlisters = stride >= 46;
  const out: CarDamage[] = [];
  for (let i = 0; i < NUM_CARS; i++) {
    r.at(HEADER_SIZE + i * stride);
    const tyresWear = r.quad(() => r.f32());
    const tyresDamage = r.quad(() => r.u8());
    const brakesDamage = r.quad(() => r.u8());
    const tyreBlisters: Quad = hasBlisters ? r.quad(() => r.u8()) : [0, 0, 0, 0];
    const frontLeftWingDamage = r.u8(), frontRightWingDamage = r.u8(), rearWingDamage = r.u8();
    const floorDamage = r.u8(), diffuserDamage = r.u8(), sidepodDamage = r.u8();
    const drsFault = r.u8(), ersFault = r.u8(), gearBoxDamage = r.u8(), engineDamage = r.u8();
    out.push({
      tyresWear, tyresDamage, brakesDamage, tyreBlisters, frontLeftWingDamage, frontRightWingDamage,
      rearWingDamage, floorDamage, diffuserDamage, sidepodDamage, drsFault, ersFault, gearBoxDamage, engineDamage,
    });
  }
  return out;
}

// ---- Session history (id 11): one car per packet, cycles through all cars.
// Header + carIdx, numLaps, numTyreStints, bestLap/S1/S2/S3 lap nums (7 bytes), then LapHistoryData[100] (14 bytes).
export interface HistoryLap { timeMs: number; s1: number; s2: number; s3: number; valid: boolean; }
export function parseSessionHistory(b: Buffer): { carIdx: number; laps: HistoryLap[] } {
  const r = new Reader(b, HEADER_SIZE);
  const carIdx = r.u8(), numLaps = r.u8();
  const laps: HistoryLap[] = [];
  for (let i = 0; i < Math.min(numLaps, 100); i++) {
    r.at(HEADER_SIZE + 7 + i * 14);
    const timeMs = r.u32();
    const s1ms = r.u16(), s1m = r.u8(), s2ms = r.u16(), s2m = r.u8(), s3ms = r.u16(), s3m = r.u8();
    const flags = r.u8();
    laps.push({
      timeMs, s1: s1m * 60000 + s1ms, s2: s2m * 60000 + s2ms, s3: s3m * 60000 + s3ms, valid: (flags & 1) === 1,
    });
  }
  return { carIdx, laps };
}
