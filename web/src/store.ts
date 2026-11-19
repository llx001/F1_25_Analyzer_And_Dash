import { create } from 'zustand';
import type { GameEvent, SessionMeta, Snapshot } from '../../shared/types';

export type Conn = 'connecting' | 'open' | 'closed';
export type View = 'live' | 'compare';

interface State {
  snap: Snapshot | null;
  conn: Conn;
  events: GameEvent[];
  liveMeta: SessionMeta | null; // lap history of the session being driven now
  lag: number; // ms from server send to render (meaningful when browser runs on the server machine)
  view: View;
}

const initialView = (): View => (location.hash === '#compare' ? 'compare' : 'live');

export const useStore = create<State>(() => ({
  snap: null, conn: 'connecting', events: [], liveMeta: null, lag: 0, view: initialView(),
}));

export const setView = (view: View) => {
  history.replaceState(null, '', view === 'live' ? location.pathname : `#${view}`);
  useStore.setState({ view });
};

export const pushEvent = (e: GameEvent) =>
  useStore.setState((s) => ({ events: [...s.events.slice(-19), e] }));

window.addEventListener('hashchange', () => useStore.setState({ view: initialView() }));
