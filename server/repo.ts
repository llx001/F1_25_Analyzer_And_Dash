// All SQL lives here: sessions, laps, traces and the track database. History (in memory, live) and the
// HTTP API both go through these functions.
import { all, get, openDb, run, tx } from './db.ts';
export { tx };
import { TRACK_SEED } from '../shared/trackSeed.ts';
import { buildOutline } from '../shared/outline.ts';
import { cornersFor as pickCorners, setStoredCorners, type Corner } from '../shared/corners.ts';
import {
  type CarLaps, type LapRecord, type LapTrace, type SessionExport, type SessionFilter, type SessionListItem,
  type SessionMeta, type TrackDetail, type TrackInfo,
} from '../shared/types.ts';

const bool = (v: unknown) => (v ? 1 : 0);
const num = (v: unknown) => (v == null ? undefined : Number(v));
const parse = <T>(s: unknown, fallback: T): T => { try { return s ? (JSON.parse(String(s)) as T) : fallback; } catch { return fallback; } };

export const validUid = (uid: string) => /^\d+$/.test(uid);

// ====================================================================== sessions

export const lapKey = (car: number, lap: number) => `${car}:${lap}`;

/** Write a session, its cars, and the given laps (all of them if `laps` is omitted) in one transaction. */
export function saveSession(m: SessionMeta, laps?: Iterable<string>) {
  tx(() => {
    run(
      `INSERT INTO sessions (uid, track_id, session_type, track_length, weather, player_car, started_at, updated_at, ended_at, name, notes, tags)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(uid) DO UPDATE SET track_id=excluded.track_id, session_type=excluded.session_type,
         track_length=excluded.track_length, weather=excluded.weather, player_car=excluded.player_car,
         updated_at=excluded.updated_at, ended_at=excluded.ended_at`,
      m.uid, m.trackId, m.sessionType, m.trackLength, m.weather ?? null, m.playerCar ?? null, m.startedAt, m.updatedAt,
      m.endedAt ?? null, m.name ?? '', m.notes ?? '', JSON.stringify(m.tags ?? []),
    );
    const wanted = laps ? new Set(laps) : null;
    for (const c of m.cars) {
      run(
        `INSERT INTO cars (session_uid, idx, name, team_id, race_number, is_player, best_lap) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(session_uid, idx) DO UPDATE SET name=excluded.name, team_id=excluded.team_id,
           race_number=excluded.race_number, is_player=excluded.is_player, best_lap=excluded.best_lap`,
        m.uid, c.idx, c.name, c.teamId, c.raceNumber ?? null, bool(c.isPlayer), c.bestLap,
      );
      for (const l of c.laps) {
        if (wanted && !wanted.has(lapKey(c.idx, l.lap))) continue;
        run(
          `INSERT INTO laps (session_uid, car, lap, time_ms, s1, s2, s3, valid, has_trace, tyre_visual, tyre_age, fuel_end, wear_avg, position, pitted)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(session_uid, car, lap) DO UPDATE SET time_ms=excluded.time_ms, s1=excluded.s1, s2=excluded.s2,
             s3=excluded.s3, valid=excluded.valid, has_trace=excluded.has_trace, tyre_visual=excluded.tyre_visual,
             tyre_age=excluded.tyre_age, fuel_end=excluded.fuel_end, wear_avg=excluded.wear_avg,
             position=excluded.position, pitted=excluded.pitted`,
          m.uid, c.idx, l.lap, l.timeMs, l.s1, l.s2, l.s3, bool(l.valid), bool(l.hasTrace), l.tyreVisual ?? null,
          l.tyreAge ?? null, l.fuelEnd ?? null, l.wearAvg ?? null, l.position ?? null,
          l.pitted == null ? null : bool(l.pitted),
        );
      }
    }
  });
}

interface SessionRow {
  uid: string; track_id: number; session_type: number; track_length: number; weather: number | null;
  player_car: number | null; started_at: number; updated_at: number; ended_at: number | null;
  name: string; notes: string; tags: string;
}

export function loadMeta(uid: string): SessionMeta | null {
  if (!validUid(uid)) return null;
  const s = get<SessionRow>('SELECT * FROM sessions WHERE uid = ?', uid);
  if (!s) return null;
  const cars: CarLaps[] = all<Record<string, unknown>>('SELECT * FROM cars WHERE session_uid = ? ORDER BY idx', uid).map((c) => ({
    idx: Number(c.idx), name: String(c.name), teamId: Number(c.team_id), raceNumber: num(c.race_number),
    isPlayer: !!c.is_player, bestLap: Number(c.best_lap), laps: [],
  }));
  const byIdx = new Map(cars.map((c) => [c.idx, c]));
  for (const l of all<Record<string, unknown>>('SELECT * FROM laps WHERE session_uid = ? ORDER BY car, lap', uid)) {
    const rec: LapRecord = {
      lap: Number(l.lap), timeMs: Number(l.time_ms), s1: Number(l.s1), s2: Number(l.s2), s3: Number(l.s3),
      valid: !!l.valid, hasTrace: !!l.has_trace,
    };
    if (l.tyre_visual != null) rec.tyreVisual = Number(l.tyre_visual);
    if (l.tyre_age != null) rec.tyreAge = Number(l.tyre_age);
    if (l.fuel_end != null) rec.fuelEnd = Number(l.fuel_end);
    if (l.wear_avg != null) rec.wearAvg = Number(l.wear_avg);
    if (l.position != null) rec.position = Number(l.position);
    if (l.pitted != null) rec.pitted = !!l.pitted;
    byIdx.get(Number(l.car))?.laps.push(rec);
  }
  return {
    uid, trackId: s.track_id, trackLength: s.track_length, sessionType: s.session_type, startedAt: s.started_at,
    updatedAt: s.updated_at, endedAt: s.ended_at ?? undefined, weather: s.weather ?? undefined,
    playerCar: s.player_car ?? undefined, name: s.name, notes: s.notes, tags: parse<string[]>(s.tags, []), cars,
  };
}

export const sessionExists = (uid: string) => !!get('SELECT 1 FROM sessions WHERE uid = ?', uid);

/** Stored sessions, newest first. Sessions without laps are hidden unless `keepUid` (the one being recorded). */
export function listSessions(f: SessionFilter, keepUid?: string): Omit<SessionListItem, 'live'>[] {
  const where: string[] = [];
  const p: (string | number)[] = [];
  if (f.track != null) { where.push('s.track_id = ?'); p.push(f.track); }
  if (f.type != null) { where.push('s.session_type = ?'); p.push(f.type); }
  if (f.from != null) { where.push('s.started_at >= ?'); p.push(f.from); }
  if (f.to != null) { where.push('s.started_at <= ?'); p.push(f.to); }
  if (f.q) {
    where.push(`(s.name LIKE ? ESCAPE '\\' OR s.notes LIKE ? ESCAPE '\\' OR s.tags LIKE ? ESCAPE '\\' OR t.name LIKE ? ESCAPE '\\')`);
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    p.push(like, like, like, like);
  }
  const rows = all<Record<string, unknown>>(
    `SELECT s.*, t.name AS track_name,
       (SELECT COUNT(*) FROM laps l WHERE l.session_uid = s.uid) AS laps,
       COALESCE((SELECT l.time_ms FROM laps l JOIN cars c ON c.session_uid = l.session_uid AND c.idx = l.car
                 WHERE l.session_uid = s.uid AND c.is_player = 1 AND l.lap = c.best_lap), 0) AS best_ms
     FROM sessions s LEFT JOIN tracks t ON t.id = s.track_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY s.updated_at DESC`,
    ...p,
  );
  return rows.filter((r) => Number(r.laps) > 0 || r.uid === keepUid).map((r) => ({
    uid: String(r.uid), trackId: Number(r.track_id), sessionType: Number(r.session_type), startedAt: Number(r.started_at),
    updatedAt: Number(r.updated_at), endedAt: r.ended_at == null ? null : Number(r.ended_at), laps: Number(r.laps),
    bestMs: Number(r.best_ms), name: String(r.name), notes: String(r.notes), tags: parse<string[]>(r.tags, []),
  }));
}

export function patchSession(uid: string, p: { name?: string; notes?: string; tags?: string[] }): boolean {
  if (!sessionExists(uid)) return false;
  if (p.name != null) run('UPDATE sessions SET name = ? WHERE uid = ?', p.name, uid);
  if (p.notes != null) run('UPDATE sessions SET notes = ? WHERE uid = ?', p.notes, uid);
  if (p.tags != null) run('UPDATE sessions SET tags = ? WHERE uid = ?', JSON.stringify(p.tags), uid);
  return true;
}

export const deleteSession = (uid: string) => validUid(uid) && run('DELETE FROM sessions WHERE uid = ?', uid) > 0;

/** Remove one lap and its trace, then recompute the car's best lap. Returns the new best lap (0 = none) or null if unknown. */
export function deleteLap(uid: string, car: number, lap: number): number | null {
  return tx(() => {
    const n = run('DELETE FROM laps WHERE session_uid = ? AND car = ? AND lap = ?', uid, car, lap);
    run('DELETE FROM traces WHERE session_uid = ? AND car = ? AND lap = ?', uid, car, lap);
    if (!n) return null;
    const best = bestLap(uid, car);
    run('UPDATE cars SET best_lap = ? WHERE session_uid = ? AND idx = ?', best, uid, car);
    return best;
  });
}

function bestLap(uid: string, car: number): number {
  return get<{ lap: number }>(
    'SELECT lap FROM laps WHERE session_uid = ? AND car = ? AND valid = 1 AND time_ms > 0 ORDER BY time_ms, lap LIMIT 1', uid, car,
  )?.lap ?? 0;
}

// ====================================================================== traces

export interface TraceRow { car: number; lap: number; v: number; binM: number; n: number; ch: LapTrace['ch'] }

export function putTrace(uid: string, t: TraceRow) {
  run(
    `INSERT INTO traces (session_uid, car, lap, v, bin_m, n, data) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(session_uid, car, lap) DO UPDATE SET v=excluded.v, bin_m=excluded.bin_m, n=excluded.n, data=excluded.data`,
    uid, t.car, t.lap, t.v, t.binM, t.n, JSON.stringify(t.ch),
  );
}

/** The LapTrace as a JSON string, ready to send. */
export function getTraceJson(uid: string, car: number, lap: number): string | null {
  if (!validUid(uid) || !Number.isInteger(car) || !Number.isInteger(lap)) return null;
  const r = get<{ v: number; bin_m: number; n: number; data: string; time_ms: number | null }>(
    `SELECT t.v, t.bin_m, t.n, t.data, l.time_ms FROM traces t
     LEFT JOIN laps l ON l.session_uid = t.session_uid AND l.car = t.car AND l.lap = t.lap
     WHERE t.session_uid = ? AND t.car = ? AND t.lap = ?`, uid, car, lap,
  );
  if (!r) return null;
  return `{"v":${r.v},"uid":"${uid}","car":${car},"lap":${lap},"timeMs":${r.time_ms ?? 0},"binM":${r.bin_m},"n":${r.n},"ch":${r.data}}`;
}

export function getTrace(uid: string, car: number, lap: number): LapTrace | null {
  const j = getTraceJson(uid, car, lap);
  return j ? (JSON.parse(j) as LapTrace) : null;
}

// ====================================================================== export / import

export function exportSession(uid: string): SessionExport | null {
  const meta = loadMeta(uid);
  if (!meta) return null;
  const traces = all<{ car: number; lap: number; v: number; bin_m: number; n: number; data: string }>(
    'SELECT car, lap, v, bin_m, n, data FROM traces WHERE session_uid = ? ORDER BY car, lap', uid,
  ).map((t) => ({ car: t.car, lap: t.lap, v: t.v, binM: t.bin_m, n: t.n, ch: JSON.parse(t.data) as LapTrace['ch'] }));
  return { format: 'f1-telemetry-session', version: 1, exportedAt: Date.now(), meta, traces };
}

/** Throws a readable Error for a file that isn't a session export. */
export function importSession(x: SessionExport, replace = false): string {
  const bad = (m: string) => { throw new Error(`not a session export: ${m}`); };
  if (!x || x.format !== 'f1-telemetry-session' || x.version !== 1) bad('wrong format');
  const m = x.meta;
  if (!m || !validUid(String(m.uid)) || !Array.isArray(m.cars) || !Array.isArray(x.traces)) bad('missing session data');
  for (const k of ['trackId', 'trackLength', 'sessionType', 'startedAt', 'updatedAt'] as const) if (!Number.isFinite(m[k])) bad(`${k} missing`);
  if (m.cars.some((c) => !Number.isInteger(c?.idx) || !Array.isArray(c.laps))) bad('bad car list');
  if (sessionExists(m.uid) && !replace) throw new Error('exists');
  tx(() => {
    if (replace) deleteSession(m.uid);
    ensureTrack(m.trackId);
    saveSession({ ...m, endedAt: m.endedAt ?? m.updatedAt });
    for (const t of x.traces) {
      if (!Number.isInteger(t.car) || !Number.isInteger(t.lap) || !t.ch || !(t.n > 0)) bad('bad trace');
      putTrace(m.uid, t);
    }
  });
  return m.uid;
}

// ====================================================================== tracks

type TrackField = 'length_m' | 'sector2_m' | 'sector3_m' | 'outline' | 'drs_zones' | 'turns' | 'race_laps' | 'pit_loss_s';

interface TrackRow {
  id: number; name: string; country: string | null; length_m: number | null; turns: number | null;
  race_laps: number | null; pit_loss_s: number | null; drs_zones: string | null; sector2_m: number | null;
  sector3_m: number | null; outline: string | null; source: string; src_json: string; updated_at: number;
}

const FIELD_API: Record<string, string> = {
  length_m: 'lengthM', sector2_m: 'sector2M', sector3_m: 'sector3M', outline: 'outline', drs_zones: 'drsZones',
  turns: 'turns', race_laps: 'raceLaps', pit_loss_s: 'pitLossS', name: 'name',
};

/** Make sure the seed rows exist. Runs at startup. Fields that were recorded are left alone. */
export function seedTracks() {
  tx(() => {
    const now = Date.now();
    for (const s of TRACK_SEED) {
      const row = get<TrackRow>('SELECT * FROM tracks WHERE id = ?', s.id);
      if (!row) {
        run(
          `INSERT INTO tracks (id, name, country, length_m, turns, race_laps, pit_loss_s, drs_zones, source, src_json, updated_at)
           VALUES (?,?,?,?,?,?,?,?, 'seed', '{}', ?)`,
          s.id, s.name, s.country, s.lengthM, s.turns, s.raceLaps, s.pitLossS, JSON.stringify(s.drsZones), now,
        );
        continue;
      }
      const rec = parse<Record<string, string>>(row.src_json, {});
      const next = { name: s.name, country: s.country, length_m: s.lengthM, turns: s.turns, race_laps: s.raceLaps,
        pit_loss_s: s.pitLossS, drs_zones: JSON.stringify(s.drsZones) };
      const changed = Object.entries(next).filter(([k, v]) => !(k in rec) && (row as unknown as Record<string, unknown>)[k] !== v);
      if (!changed.length) continue;
      for (const [k, v] of changed) run(`UPDATE tracks SET ${k} = ?, updated_at = ? WHERE id = ?`, v, now, s.id);
    }
  });
}

/** A circuit the seed doesn't know (a new game update): give it a row so recording works. */
export function ensureTrack(id: number) {
  run(`INSERT OR IGNORE INTO tracks (id, name, source, src_json, updated_at) VALUES (?, ?, 'recorded', '{}', ?)`, id, `Track ${id}`, Date.now());
}

const cornerCount = (id: number) => get<{ n: number }>('SELECT COUNT(*) AS n FROM track_corners WHERE track_id = ?', id)?.n ?? 0;

function info(r: TrackRow): TrackInfo {
  const rec = parse<Record<string, string>>(r.src_json, {});
  return {
    id: r.id, name: r.name, country: r.country, lengthM: r.length_m, turns: r.turns, raceLaps: r.race_laps,
    pitLossS: r.pit_loss_s, drsZones: parse(r.drs_zones, null), sector2M: r.sector2_m, sector3M: r.sector3_m,
    hasOutline: !!r.outline, source: r.source === 'recorded' ? 'recorded' : 'seed',
    recorded: Object.keys(rec).map((k) => FIELD_API[k] ?? k), corners: cornerCount(r.id), updatedAt: r.updated_at,
  };
}

export const listTracks = (): TrackInfo[] => all<TrackRow>('SELECT * FROM tracks ORDER BY name').map(info);

export function getTrack(id: number): TrackDetail | null {
  const r = get<TrackRow>('SELECT * FROM tracks WHERE id = ?', id);
  if (!r) return null;
  return { ...info(r), outline: parse(r.outline, null), cornerList: storedCorners(id) };
}

export function storedCorners(trackId: number): Corner[] {
  return all<Record<string, unknown>>('SELECT * FROM track_corners WHERE track_id = ? ORDER BY num', trackId).map((c, i) => ({
    id: i, name: String(c.name), entry: Number(c.entry_m), apex: Number(c.apex_m), exit: Number(c.exit_m), flat: !!c.flat,
  }));
}

/** Corner zones for a track: stored ones if the track has any, else detected on `ref`. */
export function cornersFor(trackId: number, ref: LapTrace): Corner[] {
  setStoredCorners(trackId, storedCorners(trackId));
  return pickCorners(trackId, ref);
}

/**
 * Record a measured value for a track and mark it as recorded. `onlyIfEmpty` keeps an earlier recording
 * (sector starts, outline); without it the value replaces the old one if it differs (track length).
 * Returns true if the row changed.
 */
export function recordTrackField(id: number, col: TrackField, value: number | string, onlyIfEmpty: boolean): boolean {
  const r = get<TrackRow>('SELECT * FROM tracks WHERE id = ?', id);
  if (!r) return false;
  const rec = parse<Record<string, string>>(r.src_json, {});
  const cur = (r as unknown as Record<string, unknown>)[col];
  if (onlyIfEmpty ? cur != null : cur === value) return false;
  rec[col] = 'recorded';
  run(`UPDATE tracks SET ${col} = ?, src_json = ?, source = 'recorded', updated_at = ? WHERE id = ?`, value, JSON.stringify(rec), Date.now(), id);
  return true;
}

/** Save the track outline from a stored player trace, if the track has none yet. Returns true if it was saved. */
export function recordOutline(trackId: number, tr: LapTrace): boolean {
  const r = get<{ outline: string | null }>('SELECT outline FROM tracks WHERE id = ?', trackId);
  if (!r || r.outline) return false;
  const pts = buildOutline(tr);
  return !!pts && recordTrackField(trackId, 'outline', JSON.stringify(pts), true);
}

export const hasOutline = (trackId: number) => !!get<{ outline: string | null }>('SELECT outline FROM tracks WHERE id = ?', trackId)?.outline;

export function init() {
  openDb();
  seedTracks();
}
