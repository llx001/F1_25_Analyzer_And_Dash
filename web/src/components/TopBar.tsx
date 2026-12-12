import { useEffect, useState } from 'react';
import { setView, useStore } from '../store';
import { SAFETY_CAR, SESSION_TYPES, TRACKS, WEATHER } from '../../../shared/constants';
import { fmtClock } from '../format';
import { closeSession } from '../api';
import { ConfirmButton } from '../views/Sessions';

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

export function TopBar() {
  const conn = useStore((s) => s.conn);
  const live = useStore((s) => s.snap?.live ?? false);
  const pps = useStore((s) => s.snap?.packetsPerSec ?? 0);
  const fmt = useStore((s) => s.snap?.packetFormat ?? 0);
  const sess = useStore((s) => s.snap?.session ?? null);
  const lag = useStore((s) => s.lag);
  const view = useStore((s) => s.view);
  const [fs, setFs] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'f' && !e.metaKey && !e.ctrlKey) toggleFullscreen(); };
    const onFs = () => setFs(!!document.fullscreenElement);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs); };
  }, []);

  const status = conn !== 'open' ? 'server offline' : live ? `live · ${pps} pkt/s · ${lag} ms` : 'waiting for game';
  const dot = conn !== 'open' ? 'bad' : live ? 'ok' : 'warn';

  return (
    <header className="topbar">
      <div className="brand"><span className="brand-mark" />F1 25 <b>TELEMETRY</b></div>
      <nav className="tabs">
        <button className={`tab ${view === 'live' ? 'active' : ''}`} onClick={() => setView('live')}>Live</button>
        <button className={`tab ${view === 'race' ? 'active' : ''}`} onClick={() => setView('race')}>Race</button>
        <button className={`tab ${view === 'trial' ? 'active' : ''}`} onClick={() => setView('trial')}>Trial</button>
        <button className={`tab ${view === 'compare' ? 'active' : ''}`} onClick={() => setView('compare')}>Compare</button>
        <button className={`tab ${view === 'sessions' ? 'active' : ''}`} onClick={() => setView('sessions')}>Sessions</button>
      </nav>
      <div className="topbar-info">
        {sess ? (
          <>
            <span className="chip strong">{TRACKS[sess.trackId] ?? `Track ${sess.trackId}`}</span>
            <span className="chip">{SESSION_TYPES[sess.sessionType] ?? '—'}</span>
            <span className="chip">{WEATHER[sess.weather] ?? '—'}</span>
            <span className="chip">Air {sess.airTemperature}° · Track {sess.trackTemperature}°</span>
            <span className="chip">Left {fmtClock(sess.sessionTimeLeft)}</span>
            {sess.safetyCarStatus > 0 && <span className="chip sc">{SAFETY_CAR[sess.safetyCarStatus]}</span>}
            {sess.gamePaused > 0 && <span className="chip warn">PAUSED</span>}
          </>
        ) : (
          <span className="muted">No session data yet: get out on track</span>
        )}
      </div>
      <div className="topbar-right">
        <SessionControl />
        {fmt > 0 && fmt !== 2025 && <span className="chip warn">UDP format {fmt}, expected 2025</span>}
        <span className={`status-dot ${dot}`} />
        <span className="muted mono" title="Packets per second from the game · delay from server to screen">{status}</span>
        <button className="btn" onClick={toggleFullscreen} title="Toggle fullscreen (F)">{fs ? 'Exit full' : 'Fullscreen'}</button>
      </div>
    </header>
  );
}

/** Whether the current session is being recorded, with a button to end it. */
function SessionControl() {
  const uid = useStore((s) => s.liveMeta?.uid);
  const ended = useStore((s) => !!s.liveMeta?.endedAt);
  if (!uid) return null;
  if (ended) return <span className="chip" title="Recording stopped. A new session starts when the game begins one.">Session ended</span>;
  return (
    <>
      <span className="badge live" title="Laps are being recorded">Rec</span>
      <ConfirmButton label="End session" confirm="End it?" title="Stop recording. The session stays stored."
        onConfirm={() => { closeSession(uid).catch(() => {}); }} />
    </>
  );
}
