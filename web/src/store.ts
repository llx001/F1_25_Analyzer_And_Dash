import { create } from 'zustand';
import type { GameEvent, SessionMeta, Snapshot } from '../../shared/types';

export type Conn = 'connecting' | 'open' | 'closed';
export type View = 'live' | 'race' | 'trial' | 'compare' | 'sessions';

interface State {
  snap: Snapshot | null;
  conn: Conn;
  events: (GameEvent & { id: number })[];
  liveMeta: SessionMeta | null; // lap history of the current session (check endedAt: it stays after the session is closed)
  sessionsRev: number; // bumped when the server says the stored session list changed
  compareUid: string | null; // session shown in Compare; null follows the current session
  lag: number; // ms from server send to render (meaningful when browser runs on the server machine)
  view: View;
}

const VIEWS: View[] = ['race', 'trial', 'compare', 'sessions'];
const initialView = (): View => VIEWS.find((v) => location.hash === `#${v}`) ?? 'live';

export const useStore = create<State>(() => ({
  snap: null, conn: 'connecting', events: [], liveMeta: null, sessionsRev: 0, compareUid: null, lag: 0, view: initialView(),
}));

export const setView = (view: View) => {
  history.replaceState(null, '', view === 'live' ? location.pathname : `#${view}`);
  useStore.setState({ view });
};

/** Open a stored session in Compare. */
export const openInCompare = (uid: string) => {
  useStore.setState({ compareUid: uid });
  setView('compare');
};

let eventSeq = 0;
const DEDUPE_MS = 5000;
/** Adds a toast. The game often repeats an event; identical text within 5 s is dropped. */
export const pushEvent = (e: GameEvent) =>
  useStore.setState((s) => {
    if (s.events.some((x) => x.text === e.text && e.t - x.t < DEDUPE_MS)) return s;
    return { events: [...s.events.slice(-19), { ...e, id: ++eventSeq }] };
  });

window.addEventListener('hashchange', () => useStore.setState({ view: initialView() }));
