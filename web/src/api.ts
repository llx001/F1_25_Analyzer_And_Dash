import type { LapTrace, SessionListItem, SessionMeta } from '../../shared/types';

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json() as Promise<T>;
}

export const fetchSessions = () => get<SessionListItem[]>('/api/sessions');
export const fetchMeta = (uid: string) => get<SessionMeta>(`/api/sessions/${uid}`);

const traces = new Map<string, Promise<LapTrace>>();
/** Lap traces never change once written, so they are cached for the page's lifetime. */
export function fetchTrace(uid: string, car: number, lap: number): Promise<LapTrace> {
  const key = `${uid}/${car}/${lap}`;
  let p = traces.get(key);
  if (!p) {
    p = get<LapTrace>(`/api/sessions/${uid}/trace/${car}/${lap}`);
    p.catch(() => traces.delete(key));
    traces.set(key, p);
  }
  return p;
}
