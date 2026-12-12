import {
  TRACE_CHANNELS, type LapTrace, type SessionFilter, type SessionListItem, type SessionMeta, type TrackDetail, type TrackInfo,
} from '../../shared/types';
import { setStoredCorners } from '../../shared/corners';

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json() as Promise<T>;
}

const qs = (f: SessionFilter = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v != null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const fetchSessions = (f?: SessionFilter) => get<SessionListItem[]>(`/api/sessions${qs(f)}`);
export const fetchMeta = (uid: string) => get<SessionMeta>(`/api/sessions/${uid}`);

async function send<T = unknown>(method: 'POST' | 'DELETE' | 'PATCH', url: string, body?: BodyInit | object, json = true): Promise<T> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    if (json) { init.body = JSON.stringify(body); init.headers = { 'content-type': 'application/json' }; }
    else init.body = body as BodyInit;
  }
  const r = await fetch(url, init);
  const data = (await r.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (!r.ok) throw new Error(data?.error ?? `${r.status}`);
  return data as T;
}

/** End the session being recorded. It stays stored. */
export const closeSession = (uid: string) => send('POST', `/api/sessions/${uid}/close`);

const dropTraces = (prefix: string) => { for (const k of traces.keys()) if (k.startsWith(prefix)) traces.delete(k); };

/** Delete a session and its traces for good. */
export async function deleteSession(uid: string) {
  await send('DELETE', `/api/sessions/${uid}`);
  dropTraces(`${uid}/`);
}

/** Delete several sessions. Returns the uids that could not be deleted. */
export async function deleteSessions(uids: string[]): Promise<string[]> {
  const r = await send<{ deleted: string[]; failed: string[] }>('POST', '/api/sessions/delete', { uids });
  for (const u of r.deleted) dropTraces(`${u}/`);
  return r.failed;
}

/** Remove one bad lap (and its trace) from a session. */
export async function deleteLap(uid: string, car: number, lap: number) {
  await send('DELETE', `/api/sessions/${uid}/laps/${car}/${lap}`);
  dropTraces(`${uid}/${car}/${lap}`);
}

export const patchSession = (uid: string, p: { name?: string; notes?: string; tags?: string[] }) =>
  send('PATCH', `/api/sessions/${uid}`, p);

/** Add a session from an export.json file. Resolves with its uid. */
export async function importSession(file: File, replace = false): Promise<string> {
  const r = await send<{ uid: string }>('POST', `/api/sessions/import${replace ? '?replace=1' : ''}`, await file.text(), false);
  return r.uid;
}

const traces = new Map<string, Promise<LapTrace>>();
/** Lap traces never change once written, so they are cached for the page's lifetime. */
export function fetchTrace(uid: string, car: number, lap: number): Promise<LapTrace> {
  const key = `${uid}/${car}/${lap}`;
  let p = traces.get(key);
  if (!p) {
    p = get<LapTrace>(`/api/sessions/${uid}/trace/${car}/${lap}`).then(normalize);
    p.catch(() => traces.delete(key));
    traces.set(key, p);
  }
  return p;
}

/** Traces written before v2 lack some channels: fill them with nulls so consumers can index any channel. */
function normalize(t: LapTrace): LapTrace {
  for (const c of TRACE_CHANNELS) if (!t.ch[c]) t.ch[c] = new Array(t.n).fill(null);
  return t;
}

// ---- track database
export const fetchTracks = () => get<TrackInfo[]>('/api/tracks');

const tracks = new Map<number, Promise<TrackDetail>>();
/**
 * A track with its outline and stored corners. Cached for the page's lifetime. Loading it also registers the
 * stored corners with cornersFor(), so await this before measuring corners.
 */
export function loadTrack(id: number): Promise<TrackDetail> {
  let p = tracks.get(id);
  if (!p) {
    p = get<TrackDetail>(`/api/tracks/${id}`).then((t) => { setStoredCorners(id, t.cornerList); return t; });
    p.catch(() => tracks.delete(id));
    tracks.set(id, p);
  }
  return p;
}

/** Forget a cached track (after it was changed). */
export const reloadTrack = (id: number) => { tracks.delete(id); return loadTrack(id); };

/** Download links (served with Content-Disposition: attachment). */
export const exportUrls = {
  traceCsv: (uid: string, car: number, lap: number) => `/api/sessions/${uid}/trace/${car}/${lap}.csv`,
  traceJson: (uid: string, car: number, lap: number) => `/api/sessions/${uid}/trace/${car}/${lap}?download=1`,
  lapsCsv: (uid: string) => `/api/sessions/${uid}/laps.csv`,
  sessionJson: (uid: string) => `/api/sessions/${uid}/export.json`,
  cornersCsv: (uid: string, ref?: { car: number; lap: number }) =>
    `/api/sessions/${uid}/corners.csv${ref ? `?ref=${ref.car}-${ref.lap}` : ''}`,
};
