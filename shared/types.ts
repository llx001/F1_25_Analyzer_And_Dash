// Types shared between the Node server and the web dashboard.
// Wheel arrays follow the game's order: [RL, RR, FL, FR].
export type Quad = [number, number, number, number];

export interface PacketHeader {
  packetFormat: number;
  gameYear: number;
  gameMajorVersion: number;
  gameMinorVersion: number;
  packetVersion: number;
  packetId: number;
  sessionUID: string;
  sessionTime: number;
  frameIdentifier: number;
  overallFrameIdentifier: number;
  playerCarIndex: number;
  secondaryPlayerCarIndex: number;
}

export interface CarTelemetry {
  speed: number; // km/h
  throttle: number; // 0..1
  steer: number; // -1..1
  brake: number; // 0..1
  clutch: number; // 0..100
  gear: number; // -1 R, 0 N, 1..8
  engineRPM: number;
  drs: number; // 0 off, 1 on
  revLightsPercent: number;
  brakesTemperature: Quad;
  tyresSurfaceTemperature: Quad;
  tyresInnerTemperature: Quad;
  engineTemperature: number;
  tyresPressure: Quad; // psi
}

export interface CarMotion {
  x: number;
  y: number;
  z: number;
  gLat: number;
  gLong: number;
  gVert: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface LapData {
  lastLapTimeMs: number;
  currentLapTimeMs: number;
  sector1Ms: number;
  sector2Ms: number;
  deltaToCarInFrontMs: number;
  deltaToLeaderMs: number;
  lapDistance: number;
  totalDistance: number;
  carPosition: number;
  currentLapNum: number;
  pitStatus: number; // 0 none, 1 pitting, 2 in pit area
  numPitStops: number;
  sector: number; // 0,1,2
  currentLapInvalid: number;
  penalties: number; // seconds
  gridPosition: number;
  driverStatus: number;
  resultStatus: number; // 2 = active
}

export interface CarStatus {
  tractionControl: number;
  antiLockBrakes: number;
  fuelMix: number;
  frontBrakeBias: number;
  pitLimiterStatus: number;
  fuelInTank: number;
  fuelCapacity: number;
  fuelRemainingLaps: number;
  maxRPM: number;
  idleRPM: number;
  maxGears: number;
  drsAllowed: number;
  drsActivationDistance: number;
  actualTyreCompound: number;
  visualTyreCompound: number;
  tyresAgeLaps: number;
  vehicleFiaFlags: number;
  ersStoreEnergy: number; // joules
  ersDeployMode: number;
  ersHarvestedThisLapMGUK: number;
  ersHarvestedThisLapMGUH: number;
  ersDeployedThisLap: number;
}

export interface CarDamage {
  tyresWear: Quad; // %
  tyresDamage: Quad;
  brakesDamage: Quad;
  tyreBlisters: Quad;
  frontLeftWingDamage: number;
  frontRightWingDamage: number;
  rearWingDamage: number;
  floorDamage: number;
  diffuserDamage: number;
  sidepodDamage: number;
  drsFault: number;
  ersFault: number;
  gearBoxDamage: number;
  engineDamage: number;
}

export interface Participant {
  aiControlled: number;
  driverId: number;
  teamId: number;
  raceNumber: number;
  nationality: number;
  name: string;
  yourTelemetry: number; // 0 restricted, 1 public
  showOnlineNames: number; // 0 off: the game sends "Player" instead of the gamertag
}

export interface SessionInfo {
  weather: number;
  trackTemperature: number;
  airTemperature: number;
  totalLaps: number;
  trackLength: number;
  sessionType: number;
  trackId: number;
  sessionTimeLeft: number;
  sessionDuration: number;
  pitSpeedLimit: number;
  gamePaused: number;
  safetyCarStatus: number;
}

export interface CarSummary {
  idx: number;
  name: string;
  teamId: number;
  raceNumber: number;
  position: number;
  lapNum: number;
  lapDistance: number;
  x: number;
  z: number;
  lastLapTimeMs: number;
  deltaToLeaderMs: number;
  deltaToCarInFrontMs: number; // interval to the car one position ahead
  pitStatus: number;
  tyre: number;
  tyreAge: number;
  isPlayer: boolean;
  resultStatus: number;
}

export interface PlayerState {
  telemetry: CarTelemetry | null;
  motion: CarMotion | null;
  lap: LapData | null;
  status: CarStatus | null;
  damage: CarDamage | null;
  bestLapTimeMs: number;
}

export interface Snapshot {
  type: 'snapshot';
  t: number; // server wall clock ms
  live: boolean; // received a packet in the last 2s
  packetsPerSec: number;
  packetFormat: number;
  sessionUID: string;
  sessionTime: number;
  playerIdx: number;
  session: SessionInfo | null;
  player: PlayerState;
  cars: CarSummary[];
}

export interface GameEvent {
  type: 'event';
  t: number;
  code: string;
  text: string;
}

export type ServerMessage = Snapshot | GameEvent | LapsMessage | SessionsMessage;

// ---------- Lap history (stored by the server, per session) ----------

export interface LapRecord {
  lap: number;
  timeMs: number;
  s1: number;
  s2: number;
  s3: number;
  valid: boolean;
  hasTrace: boolean; // a full telemetry trace is stored for this lap
  // Strategy data captured as the lap ended. Missing on laps recorded before it existed and on laps
  // that were refined from the session history alone. fuelEnd and wearAvg are player only.
  tyreVisual?: number; // visual compound, see TYRES
  tyreAge?: number; // laps on this set
  fuelEnd?: number; // kg in the tank at the line
  wearAvg?: number; // mean tyre wear %, 0..100
  position?: number;
  pitted?: boolean; // the car was in the pit lane during this lap
}

export interface CarLaps {
  idx: number;
  name: string;
  teamId: number;
  raceNumber?: number;
  isPlayer: boolean;
  laps: LapRecord[];
  bestLap: number; // lap number of best valid lap, 0 if none
}

export interface SessionMeta {
  uid: string;
  trackId: number;
  trackLength: number;
  sessionType: number;
  startedAt: number;
  updatedAt: number;
  /** Set when the session was closed (the game sent Session Ended, a new session replaced it, or the user ended it). */
  endedAt?: number;
  weather?: number;
  playerCar?: number;
  /** Set by the user in the session browser. */
  name?: string;
  notes?: string;
  tags?: string[];
  cars: CarLaps[];
}

export interface SessionListItem {
  uid: string;
  trackId: number;
  sessionType: number;
  startedAt: number;
  updatedAt: number;
  /** When it ended. null while it is the session being recorded. Sessions left open by a crash report their last update. */
  endedAt: number | null;
  laps: number;
  /** Best valid lap of the player (ms), 0 if none. */
  bestMs: number;
  /** This is the session being recorded right now. */
  live: boolean;
  name: string;
  notes: string;
  tags: string[];
}

/** Query of GET /api/sessions. */
export interface SessionFilter {
  track?: number;
  type?: number;
  q?: string;
  from?: number; // ms since epoch, started at or after
  to?: number;
}

// ---------- Track database ----------

export type TrackSource = 'seed' | 'recorded';

export interface TrackInfo {
  id: number;
  name: string;
  country: string | null;
  lengthM: number | null;
  turns: number | null;
  raceLaps: number | null;
  pitLossS: number | null;
  /** A count (seed) or a list of [start, end] lap distances in metres (recorded in the dev editor). */
  drsZones: number | [number, number][] | null;
  sector2M: number | null;
  sector3M: number | null;
  hasOutline: boolean;
  /** 'recorded' as soon as any field was recorded or edited. */
  source: TrackSource;
  /** Where each field came from, for the fields that were recorded. Everything else is seed data. */
  recorded: string[];
  corners: number;
  updatedAt: number;
}

export interface StoredCorner {
  id: number; // 0-based
  name: string;
  entry: number;
  apex: number;
  exit: number;
  flat: boolean;
}

export interface TrackDetail extends TrackInfo {
  /** Points every OUTLINE_STEP_M metres of lap distance from the start line, game world x/z. */
  outline: [number, number][] | null;
  cornerList: StoredCorner[];
}

/** Spacing of the stored track outline points. */
export const OUTLINE_STEP_M = 10;

/** Format of GET /api/sessions/:uid/export.json and POST /api/sessions/import. */
export interface SessionExport {
  format: 'f1-telemetry-session';
  version: 1;
  exportedAt: number;
  meta: SessionMeta;
  traces: { car: number; lap: number; v: number; binM: number; n: number; ch: LapTrace['ch'] }[];
}

/**
 * Channels stored per lap, binned every BIN_M metres of lap distance. time = lap time in ms.
 * throttle/brake/steer/ers are %, gLat/gLong in g, drs and invalid are 0/1.
 * Traces written before v2 only have the first nine channels (the web client fills the rest with nulls).
 */
export const TRACE_CHANNELS = [
  'speed', 'throttle', 'brake', 'gear', 'rpm', 'steer', 'time', 'x', 'z',
  'gLat', 'gLong', 'drs', 'ers', 'invalid',
] as const;
export const TRACE_VERSION = 2;
export type TraceChannel = (typeof TRACE_CHANNELS)[number];

export interface LapTrace {
  v?: number; // trace format version (missing = 1)
  uid: string;
  car: number;
  lap: number;
  timeMs: number;
  binM: number;
  n: number;
  ch: Record<TraceChannel, (number | null)[]>;
}

/** Lap history of the session being recorded. meta is null when there is none (e.g. it was deleted). */
export interface LapsMessage {
  type: 'laps';
  meta: SessionMeta | null;
}

/** The list of stored sessions changed (one started, ended or was deleted): refetch /api/sessions. */
export interface SessionsMessage {
  type: 'sessions';
}
