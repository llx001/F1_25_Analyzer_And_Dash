import { TRACE_CHANNELS, type LapTrace, type SessionListItem, type SessionMeta } from '../../shared/types';

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json() as Promise<T>;
}

export const fetchSessions = () => get<SessionListItem[]>('/api/sessions');
export const fetchMeta = (uid: string) => get<SessionMeta>(`/api/sessions/${uid}`);

async function send(method: 'POST' | 'DELETE', url: string) {
  const r = await fetch(url, { method });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `${r.status}`);
}

/** End the session being recorded. It stays stored. */
export const closeSession = (uid: string) => send('POST', `/api/sessions/${uid}/close`);

/** Delete a session and its traces for good. */
export async function deleteSession(uid: string) {
  await send('DELETE', `/api/sessions/${uid}`);
  for (const k of traces.keys()) if (k.startsWith(`${uid}/`)) traces.delete(k);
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

/** Download links (served with Content-Disposition: attachment). */
export const exportUrls = {
  traceCsv: (uid: string, car: number, lap: number) => `/api/sessions/${uid}/trace/${car}/${lap}.csv`,
  traceJson: (uid: string, car: number, lap: number) => `/api/sessions/${uid}/trace/${car}/${lap}?download=1`,
  lapsCsv: (uid: string) => `/api/sessions/${uid}/laps.csv`,
  cornersCsv: (uid: string, ref?: { car: number; lap: number }) =>
    `/api/sessions/${uid}/corners.csv${ref ? `?ref=${ref.car}-${ref.lap}` : ''}`,
};
