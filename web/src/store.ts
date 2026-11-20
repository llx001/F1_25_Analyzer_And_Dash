import { create } from 'zustand';
import type { GameEvent, SessionMeta, Snapshot } from '../../shared/types';

export type Conn = 'connecting' | 'open' | 'closed';
export type View = 'live' | 'race' | 'compare';

interface State {
  snap: Snapshot | null;
  conn: Conn;
  events: (GameEvent & { id: number })[];
  liveMeta: SessionMeta | null; // lap history of the session being driven now
  lag: number; // ms from server send to render (meaningful when browser runs on the server machine)
  view: View;
}

const initialView = (): View => (location.hash === '#compare' ? 'compare' : location.hash === '#race' ? 'race' : 'live');

export const useStore = create<State>(() => ({
  snap: null, conn: 'connecting', events: [], liveMeta: null, lag: 0, view: initialView(),
}));

export const setView = (view: View) => {
  history.replaceState(null, '', view === 'live' ? location.pathname : `#${view}`);
  useStore.setState({ view });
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
