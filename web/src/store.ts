import { create } from 'zustand';
import type { GameEvent, SessionMeta, Snapshot } from '../../shared/types';
import { HOME, hashOf, parseHash, type ModeId, type Route } from './routes';

export type Conn = 'connecting' | 'open' | 'closed';

interface State {
  snap: Snapshot | null;
  conn: Conn;
  events: (GameEvent & { id: number })[];
  liveMeta: SessionMeta | null; // lap history of the current session (check endedAt: it stays after the session is closed)
  sessionsRev: number; // bumped when the server says the stored session list changed
  compareUid: string | null; // session shown in Compare; null follows the current session
  /** A lap to open in Compare: side A shows it, side B the same driver's best other lap. Consumed by Compare. */
  compareFocus: { uid: string; car: number; lap: number } | null;
  lag: number; // ms from server send to render (meaningful when browser runs on the server machine)
  route: Route;
  /** Per device: hide the top bar on dash screens. */
  kiosk: boolean;
  /** Kiosk bar shown for a moment (corner tap or Esc). */
  peek: boolean;
}

const LAST_ROUTE = 'route';
const KIOSK = 'kiosk';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

/** The route from the URL; with no hash, the one this device last used (or home on a first visit). */
function initialRoute(): Route {
  const r = parseHash(location.hash);
  if (r) return r;
  const last = parseHash(read(LAST_ROUTE) ?? '');
  return last ?? HOME;
}

const start = initialRoute();
// Rewrite old (#race) and empty URLs to the canonical form without adding a history entry.
if (hashOf(start) !== location.hash) history.replaceState(null, '', hashOf(start));

export const useStore = create<State>(() => ({
  snap: null, conn: 'connecting', events: [], liveMeta: null, sessionsRev: 0, compareUid: null, compareFocus: null, lag: 0,
  route: start, kiosk: read(KIOSK) === '1', peek: false,
}));

const remember = (r: Route) => { if (r.mode) write(LAST_ROUTE, hashOf(r)); };
remember(start);

/** Go to a screen (or home). Adds a history entry, so Back works. */
export function navigate(route: Route) {
  const cur = useStore.getState().route;
  if (cur.mode === route.mode && cur.screen === route.screen) return;
  history.pushState(null, '', hashOf(route));
  remember(route);
  useStore.setState({ route, peek: false });
}

export const go = (mode: ModeId, screen: string) => navigate({ mode, screen });
export const goHome = () => navigate(HOME);

export function setKiosk(on: boolean) {
  write(KIOSK, on ? '1' : '0');
  useStore.setState({ kiosk: on, peek: false });
}

let peekTimer = 0;
/** Show the top bar for a few seconds on a kiosk screen. */
export function peekBar(on = true) {
  clearTimeout(peekTimer);
  useStore.setState({ peek: on });
  if (on) peekTimer = window.setTimeout(() => useStore.setState({ peek: false }), 8000);
}

/** Open a stored session in Compare, optionally with one lap on side A. */
export const openInCompare = (uid: string, focus?: { car: number; lap: number }) => {
  useStore.setState({ compareUid: uid, compareFocus: focus ? { uid, ...focus } : null });
  go('analysis', 'compare');
};

let eventSeq = 0;
const DEDUPE_MS = 5000;
/** Adds a toast. The game often repeats an event; identical text within 5 s is dropped. */
export const pushEvent = (e: GameEvent) =>
  useStore.setState((s) => {
    if (s.events.some((x) => x.text === e.text && e.t - x.t < DEDUPE_MS)) return s;
    return { events: [...s.events.slice(-19), { ...e, id: ++eventSeq }] };
  });

// Back/Forward, or someone editing the hash by hand
const onUrl = () => {
  const r = parseHash(location.hash) ?? HOME;
  remember(r);
  useStore.setState({ route: r, peek: false });
};
window.addEventListener('popstate', onUrl);
window.addEventListener('hashchange', onUrl);
