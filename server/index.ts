// UDP (game) -> parse -> WebSocket (dashboard). Also serves the lap history API and the built web app.
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { TelemetryState } from './state.ts';
import { Recorder } from './recorder.ts';
import { PacketId } from './parser.ts';
import { cornersCsv, fileBase, lapsCsv, readTrace, traceCsv } from './export.ts';
import * as repo from './repo.ts';
import type { LapsMessage, SessionExport, SessionFilter, SessionsMessage } from '../shared/types.ts';

const UDP_PORT = Number(process.env.UDP_PORT ?? 22025);
const HTTP_PORT = Number(process.env.HTTP_PORT ?? 3025);
const BROADCAST_HZ = Number(process.env.BROADCAST_HZ ?? 60);
const RECORD = process.argv.includes('--record') || process.env.RECORD === '1';
const DIST = path.resolve('web/dist');
const PACKET_ID_OFFSET = 6;
const IMPORT_LIMIT = 512 << 20; // a long session export with every car's traces is tens of MB
const MAX_BUFFERED = 512 * 1024; // skip frames for clients that can't keep up instead of queueing lag

const state = new TelemetryState(
  (meta) => broadcast(JSON.stringify({ type: 'laps', meta } satisfies LapsMessage), true),
  () => broadcast(JSON.stringify({ type: 'sessions' } satisfies SessionsMessage), true),
);
const recorder = RECORD ? new Recorder() : null;
if (recorder) console.log(`[rec] recording raw packets to ${recorder.file}`);

// ---- UDP in. Snapshots are pushed as soon as a CarTelemetry packet lands (lowest latency),
// capped at BROADCAST_HZ. A slow heartbeat keeps status fresh when the game is quiet.
let lastSnapshotAt = 0;
function pushSnapshot() {
  if (!wss.clients.size) return;
  const now = performance.now();
  if (now - lastSnapshotAt < 1000 / BROADCAST_HZ - 2) return;
  lastSnapshotAt = now;
  broadcast(JSON.stringify(state.snapshot()));
}

const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
udp.on('message', (msg) => {
  recorder?.write(msg);
  const ev = state.ingest(msg);
  if (ev) broadcast(JSON.stringify(ev), true);
  if (msg.length > PACKET_ID_OFFSET && msg[PACKET_ID_OFFSET] === PacketId.CarTelemetry) pushSnapshot();
});
udp.on('error', (err) => console.error('[udp]', err));
udp.bind(UDP_PORT, '0.0.0.0', () => console.log(`[udp] listening on 0.0.0.0:${UDP_PORT}`));
setInterval(() => { if (performance.now() - lastSnapshotAt > 250) pushSnapshot(); }, 250);

// ---- HTTP: API + static build
const MIME: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2',
};

function json(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/**
 * Mutating requests must come from this server's own pages. Browsers send Origin on cross-site POSTs,
 * so a random website can't make a visitor's browser end or delete sessions on the LAN.
 * In dev the Vite proxy forwards both Host and Origin untouched, so they still match.
 */
function sameOrigin(req: http.IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return true; // curl and friends
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

function download(res: http.ServerResponse, body: string, filename: string, type: string) {
  res.writeHead(200, {
    'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store',
    'content-disposition': `attachment; filename="${filename}"`,
  });
  res.end(body);
}

/** Read a JSON request body (limit in bytes). Rejects with an Error carrying `status`. */
function readJson(req: http.IncomingMessage, limit: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const fail = (status: number, msg: string) => { const e = new Error(msg) as Error & { status: number }; e.status = status; reject(e); };
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) { fail(413, 'body too large'); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')); } catch { fail(400, 'invalid JSON'); } });
    req.on('error', () => fail(400, 'request failed'));
  });
}

const int = (v: string | null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : undefined);

function parseFilter(url: URL): SessionFilter {
  const q = url.searchParams;
  return { track: int(q.get('track')), type: int(q.get('type')), from: int(q.get('from')), to: int(q.get('to')), q: q.get('q')?.trim() || undefined };
}

function parsePatch(b: unknown): { name?: string; notes?: string; tags?: string[] } | string {
  if (!b || typeof b !== 'object') return 'expected an object';
  const { name, notes, tags } = b as Record<string, unknown>;
  const out: { name?: string; notes?: string; tags?: string[] } = {};
  if (name !== undefined) { if (typeof name !== 'string' || name.length > 120) return 'name must be a string of at most 120 characters'; out.name = name.trim(); }
  if (notes !== undefined) { if (typeof notes !== 'string' || notes.length > 10000) return 'notes must be a string of at most 10000 characters'; out.notes = notes; }
  if (tags !== undefined) {
    if (!Array.isArray(tags) || tags.length > 30 || tags.some((t) => typeof t !== 'string' || !t.trim() || t.length > 40)) return 'tags must be up to 30 short strings';
    out.tags = [...new Set(tags.map((t: string) => t.trim()))];
  }
  return out;
}

// Sessions
//   GET    /api/sessions[?track=&type=&q=&from=&to=]  -> SessionListItem[] (newest first; from/to are ms since epoch)
//   GET    /api/sessions/:uid                         -> SessionMeta
//   PATCH  /api/sessions/:uid                         {name?, notes?, tags?}
//   DELETE /api/sessions/:uid                         -> delete a session and its traces
//   POST   /api/sessions/delete                       {uids: string[]} -> {deleted, failed}
//   POST   /api/sessions/:uid/close                   -> end the session being recorded (it stays stored)
//   DELETE /api/sessions/:uid/laps/:car/:lap          -> delete one lap and its trace
//   GET    /api/sessions/:uid/trace/:car/:lap         -> LapTrace (?download=1 to save as a file)
//   GET    /api/sessions/:uid/trace/:car/:lap.csv     -> one row per distance bin
//   GET    /api/sessions/:uid/laps.csv                -> lap/sector times of every car
//   GET    /api/sessions/:uid/corners.csv[?ref=c-l]   -> per-corner metrics of every traced lap
//   GET    /api/sessions/:uid/export.json             -> the whole session, for backup or another machine
//   POST   /api/sessions/import[?replace=1]           <- an export.json
// Tracks
//   GET    /api/tracks                                -> TrackInfo[]
//   GET    /api/tracks/:id                            -> TrackDetail (outline and stored corners)
async function api(req: http.IncomingMessage, url: URL, res: http.ServerResponse) {
  const parts = url.pathname.split('/').filter(Boolean);
  const h = state.history;
  const method = req.method ?? 'GET';
  const mutating = method !== 'GET' && method !== 'HEAD';
  if (mutating && !sameOrigin(req)) return json(res, 403, { error: 'cross-origin request refused' });

  if (parts[1] === 'tracks') {
    if (mutating) return json(res, 405, { error: 'method not allowed' });
    if (parts.length === 2) return json(res, 200, repo.listTracks());
    const t = parts.length === 3 ? repo.getTrack(Number(parts[2])) : null;
    return t ? json(res, 200, t) : json(res, 404, { error: 'no such track' });
  }
  if (parts[1] !== 'sessions') return json(res, 404, { error: 'not found' });

  if (mutating) {
    const uid = parts[2];
    if (parts.length === 3 && uid === 'delete' && method === 'POST') {
      const b = (await readJson(req, 1 << 20)) as { uids?: unknown } | null;
      if (!Array.isArray(b?.uids) || b.uids.some((u) => typeof u !== 'string')) return json(res, 400, { error: 'expected {uids: string[]}' });
      const uids = b.uids as string[];
      const deleted = uids.filter((u) => h.remove(u));
      return json(res, 200, { deleted, failed: uids.filter((u) => !deleted.includes(u)) });
    }
    if (parts.length === 3 && uid === 'import' && method === 'POST') {
      try {
        const uid = h.import((await readJson(req, IMPORT_LIMIT)) as SessionExport, url.searchParams.get('replace') === '1');
        return json(res, 200, { ok: true, uid });
      } catch (e) {
        const err = e as Error & { status?: number };
        if (err.message === 'exists') return json(res, 409, { error: 'that session is already stored' });
        return json(res, err.status ?? 400, { error: err.message });
      }
    }
    if (parts.length === 3 && method === 'DELETE') {
      return h.remove(uid) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'no such session' });
    }
    if (parts.length === 3 && method === 'PATCH') {
      const p = parsePatch(await readJson(req, 64 << 10));
      if (typeof p === 'string') return json(res, 400, { error: p });
      return h.patch(uid, p) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'no such session' });
    }
    if (parts.length === 4 && parts[3] === 'close' && method === 'POST') {
      if (h.meta?.uid !== uid) return json(res, 404, { error: 'no such session' });
      if (!h.active) return json(res, 409, { error: 'session already ended' });
      h.close();
      return json(res, 200, { ok: true });
    }
    if (parts.length === 6 && parts[3] === 'laps' && method === 'DELETE') {
      return h.removeLap(uid, Number(parts[4]), Number(parts[5])) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'no such lap' });
    }
    return json(res, 405, { error: 'method not allowed' });
  }

  if (parts.length === 2) return json(res, 200, h.list(parseFilter(url)));
  const uid = parts[2];
  const m = h.getMeta(uid);
  if (!m) return json(res, 404, { error: 'no such session' });
  if (parts.length === 3) return json(res, 200, m);
  if (parts.length === 4 && parts[3] === 'export.json') {
    h.persist();
    const x = repo.exportSession(uid);
    return x ? download(res, JSON.stringify(x), `${fileBase(m)}.json`, 'application/json') : json(res, 404, { error: 'no such session' });
  }
  if (parts.length === 4 && parts[3] === 'laps.csv') return download(res, lapsCsv(m), `${fileBase(m)}-laps.csv`, 'text/csv');
  if (parts.length === 4 && parts[3] === 'corners.csv') {
    const r = /^(\d+)-(\d+)$/.exec(url.searchParams.get('ref') ?? '');
    const body = cornersCsv(h, m, r ? { car: Number(r[1]), lap: Number(r[2]) } : undefined);
    return body ? download(res, body, `${fileBase(m)}-corners.csv`, 'text/csv') : json(res, 404, { error: 'no trace' });
  }
  if (parts[3] === 'trace' && parts.length === 6) {
    const isCsv = parts[5].endsWith('.csv');
    const car = Number(parts[4]), lap = Number(isCsv ? parts[5].slice(0, -4) : parts[5]);
    const name = `${fileBase(m)}-car${car}-lap${lap}`;
    if (isCsv) {
      const tr = readTrace(h, uid, car, lap);
      return tr ? download(res, traceCsv(tr), `${name}.csv`, 'text/csv') : json(res, 404, { error: 'no trace' });
    }
    const body = h.getTraceJson(uid, car, lap);
    if (!body) return json(res, 404, { error: 'no trace' });
    res.writeHead(200, {
      'content-type': 'application/json', 'cache-control': 'no-cache',
      ...(url.searchParams.has('download') ? { 'content-disposition': `attachment; filename="${name}.json"` } : {}),
    });
    res.end(body);
    return;
  }
  json(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/api/')) {
    api(req, url, res).catch((e: Error & { status?: number }) => {
      if (res.headersSent) return res.end();
      if (!e.status) console.error('[api]', e);
      json(res, e.status ?? 500, { error: e.status ? e.message : 'internal error' });
    });
    return;
  }
  if (!fs.existsSync(DIST)) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Dev mode: open the Vite dev server on port 5025 (or run `npm start` to build).');
    return;
  }
  let file = path.join(DIST, path.normalize(url.pathname));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(DIST, 'index.html');
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });
wss.on('connection', (ws, req) => {
  console.log(`[ws] client connected ${req.socket.remoteAddress}`);
  ws.send(JSON.stringify(state.snapshot()));
  ws.send(JSON.stringify({ type: 'laps', meta: state.history.meta } satisfies LapsMessage));
});

/** reliable=true for events/lap updates: always sent. Snapshots are dropped for backed-up clients. */
function broadcast(data: string, reliable = false) {
  for (const c of wss.clients) {
    if (c.readyState !== WebSocket.OPEN) continue;
    if (!reliable && c.bufferedAmount > MAX_BUFFERED) continue;
    c.send(data);
  }
}

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[http] port ${HTTP_PORT} is in use. Another copy of the server is probably running:`);
    console.error(`       lsof -nP -iTCP:${HTTP_PORT} -sTCP:LISTEN   (or set HTTP_PORT=...)`);
    process.exit(1);
  }
  throw err;
});

server.listen(HTTP_PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n!.address);
  console.log(`[http] ws/api/app on :${HTTP_PORT}`);
  console.log(`[lan] point the game's UDP IP at one of: ${ips.join(', ') || '127.0.0.1'} (port ${UDP_PORT})`);
});

const shutdown = () => { state.history.flush(); recorder?.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
