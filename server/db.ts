// SQLite store (node:sqlite, built into Node, no dependency). One file, WAL, versioned migrations.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DB_PATH = path.resolve(process.env.DB_PATH ?? 'data/telemetry.db');

/** Append only: the index + 1 is the schema version stored in PRAGMA user_version. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE tracks (
    id        INTEGER PRIMARY KEY,
    name      TEXT NOT NULL,
    country   TEXT,
    length_m  INTEGER,
    turns     INTEGER,
    race_laps INTEGER,
    pit_loss_s REAL,
    drs_zones TEXT,             -- JSON: number of zones, or [{start,end}] once recorded
    sector2_m REAL,             -- lap distance where sector 2 starts
    sector3_m REAL,
    outline   TEXT,             -- JSON: [[x,z], ...] downsampled
    source    TEXT NOT NULL DEFAULT 'seed',   -- seed | recorded. Seed refresh never overwrites recorded values
    src_json  TEXT NOT NULL DEFAULT '{}',     -- per-field source: {"length_m":"recorded", ...}
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE track_corners (
    track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    num      INTEGER NOT NULL,
    name     TEXT NOT NULL,
    entry_m  REAL NOT NULL,
    apex_m   REAL NOT NULL,
    exit_m   REAL NOT NULL,
    flat     INTEGER NOT NULL DEFAULT 0,
    source   TEXT NOT NULL DEFAULT 'recorded',
    PRIMARY KEY (track_id, num)
  );
  CREATE TABLE sessions (
    uid          TEXT PRIMARY KEY,
    track_id     INTEGER NOT NULL,
    session_type INTEGER NOT NULL,
    track_length INTEGER NOT NULL,
    weather      INTEGER,
    player_car   INTEGER,
    started_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    ended_at     INTEGER,
    name         TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX sessions_track ON sessions(track_id);
  CREATE INDEX sessions_started ON sessions(started_at);
  CREATE TABLE cars (
    session_uid TEXT NOT NULL REFERENCES sessions(uid) ON DELETE CASCADE,
    idx         INTEGER NOT NULL,
    name        TEXT NOT NULL,
    team_id     INTEGER NOT NULL,
    race_number INTEGER,
    is_player   INTEGER NOT NULL DEFAULT 0,
    best_lap    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (session_uid, idx)
  );
  CREATE TABLE laps (
    session_uid TEXT NOT NULL REFERENCES sessions(uid) ON DELETE CASCADE,
    car         INTEGER NOT NULL,
    lap         INTEGER NOT NULL,
    time_ms     INTEGER NOT NULL,
    s1 INTEGER NOT NULL, s2 INTEGER NOT NULL, s3 INTEGER NOT NULL,
    valid       INTEGER NOT NULL,
    has_trace   INTEGER NOT NULL DEFAULT 0,
    tyre_visual INTEGER,
    tyre_age    INTEGER,
    fuel_end    REAL,           -- kg in tank at the end of the lap (player only)
    wear_avg    REAL,           -- mean tyre wear % at the end of the lap (player only)
    position    INTEGER,
    pitted      INTEGER,
    PRIMARY KEY (session_uid, car, lap)
  );
  CREATE TABLE traces (
    session_uid TEXT NOT NULL REFERENCES sessions(uid) ON DELETE CASCADE,
    car  INTEGER NOT NULL,
    lap  INTEGER NOT NULL,
    v    INTEGER NOT NULL,
    bin_m INTEGER NOT NULL,
    n    INTEGER NOT NULL,
    data TEXT NOT NULL,         -- JSON: the LapTrace channels ({"speed":[...],...})
    PRIMARY KEY (session_uid, car, lap)
  );
  `,
];

let db: DatabaseSync | null = null;

export function openDb(file = DB_PATH): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
  const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    console.log(`[db] migrated to schema v${v + 1}`);
  }
  return db;
}

type Row = Record<string, unknown>;
type Params = SQLInputValue[];

const stmts = new Map<string, ReturnType<DatabaseSync['prepare']>>();
const prep = (sql: string) => {
  let s = stmts.get(sql);
  if (!s) { s = openDb().prepare(sql); stmts.set(sql, s); }
  return s;
};

/** All rows. */
export const all = <T = Row>(sql: string, ...p: Params) => prep(sql).all(...p) as T[];
/** First row or undefined. */
export const get = <T = Row>(sql: string, ...p: Params) => prep(sql).get(...p) as T | undefined;
/** Run a statement; returns how many rows changed. */
export const run = (sql: string, ...p: Params) => Number(prep(sql).run(...p).changes);

/** Run fn inside one transaction (nested calls join the outer one). */
let depth = 0;
export function tx<T>(fn: () => T): T {
  const d = openDb();
  if (depth > 0) return fn();
  d.exec('BEGIN');
  depth++;
  try { const r = fn(); d.exec('COMMIT'); return r; }
  catch (e) { d.exec('ROLLBACK'); throw e; }
  finally { depth--; }
}
