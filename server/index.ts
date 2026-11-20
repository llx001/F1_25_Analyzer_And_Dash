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
import type { LapsMessage, SessionsMessage } from '../shared/types.ts';

const UDP_PORT = Number(process.env.UDP_PORT ?? 22025);
const HTTP_PORT = Number(process.env.HTTP_PORT ?? 3025);
const BROADCAST_HZ = Number(process.env.BROADCAST_HZ ?? 60);
const RECORD = process.argv.includes('--record') || process.env.RECORD === '1';
const DIST = path.resolve('web/dist');
const PACKET_ID_OFFSET = 6;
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

// GET /api/sessions                              -> SessionListItem[]
// GET /api/sessions/:uid                         -> SessionMeta
// GET /api/sessions/:uid/trace/:car/:lap         -> LapTrace (?download=1 to save as a file)
// GET /api/sessions/:uid/trace/:car/:lap.csv     -> one row per distance bin
// GET /api/sessions/:uid/laps.csv                -> lap/sector times of every car
// GET /api/sessions/:uid/corners.csv[?ref=c-l]   -> per-corner metrics of every traced lap
// POST   /api/sessions/:uid/close                -> end the session being recorded (it stays stored)
// DELETE /api/sessions/:uid                      -> delete a session and its traces
function api(req: http.IncomingMessage, url: URL, res: http.ServerResponse) {
  const parts = url.pathname.split('/').filter(Boolean);
  const h = state.history;
  if (parts[1] !== 'sessions') return json(res, 404, { error: 'not found' });
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    if (!sameOrigin(req)) return json(res, 403, { error: 'cross-origin request refused' });
    const uid = parts[2];
    if (parts.length === 3 && method === 'DELETE') {
      return h.remove(uid) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'no such session' });
    }
    if (parts.length === 4 && parts[3] === 'close' && method === 'POST') {
      if (h.meta?.uid !== uid) return json(res, 404, { error: 'no such session' });
      if (!h.active) return json(res, 409, { error: 'session already ended' });
      h.close();
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'method not allowed' });
  }
  if (parts.length === 2) return json(res, 200, h.list());
  const uid = parts[2];
  const m = h.getMeta(uid);
  if (!m) return json(res, 404, { error: 'no such session' });
  if (parts.length === 3) return json(res, 200, m);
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
    const file = h.tracePath(uid, car, lap);
    if (!file) return json(res, 404, { error: 'no trace' });
    res.writeHead(200, {
      'content-type': 'application/json', 'cache-control': 'no-cache',
      ...(url.searchParams.has('download') ? { 'content-disposition': `attachment; filename="${name}.json"` } : {}),
    });
    fs.createReadStream(file).pipe(res);
    return;
  }
  json(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/api/')) return api(req, url, res);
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
