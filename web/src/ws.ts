import type { ServerMessage, Snapshot } from '../../shared/types';
import { pushEvent, useStore } from './store';
import { laps } from './laps';
import { race } from './race';
import { trial } from './trial';
import { voice } from './voice';

// Connect straight to the Node server (skip the Vite proxy). In a production build the
// page is served by that same server, so the current port is right.
const PORT = import.meta.env.DEV ? __SERVER_PORT__ : location.port;

// Messages are parsed as they arrive, but React renders at most once per animation frame,
// using the newest snapshot. If rendering falls behind, frames are dropped instead of
// queueing up, so the dashboard never lags further and further behind the game.
let pending: Snapshot | null = null;
let raf = 0;
const flush = () => {
  raf = 0;
  const s = pending!;
  pending = null;
  useStore.setState({ snap: s, lag: Math.max(0, Date.now() - s.t) });
};

export function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.hostname}:${PORT}/ws`);
  useStore.setState({ conn: 'connecting' });
  ws.onopen = () => useStore.setState({ conn: 'open' });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data) as ServerMessage;
    if (msg.type === 'snapshot') {
      laps.ingest(msg); // cheap, keeps every sample for the live trace
      race.ingest(msg); // gap trends for the Race dash
      trial.ingest(msg); // live corner analysis for the Trial view (must run after laps.ingest)
      voice.ingest(msg, useStore.getState().liveMeta); // spoken calls (after race and trial)
      pending = msg;
      if (!raf) raf = requestAnimationFrame(flush);
    } else if (msg.type === 'event') {
      pushEvent(msg);
      voice.onEvent(msg);
    } else if (msg.type === 'laps') {
      useStore.setState({ liveMeta: msg.meta });
    } else if (msg.type === 'sessions') {
      useStore.setState((s) => ({ sessionsRev: s.sessionsRev + 1 }));
    }
  };
  ws.onclose = () => {
    useStore.setState({ conn: 'closed' });
    setTimeout(connect, 1000);
  };
}
