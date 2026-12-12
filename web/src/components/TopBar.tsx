import { useEffect, useState } from 'react';
import { go, goHome, setKiosk, useStore } from '../store';
import { MODES, modeForSession, modeOf, screenOf } from '../routes';
import { SAFETY_CAR, SESSION_TYPES, TRACKS, WEATHER } from '../../../shared/constants';
import { fmtClock } from '../format';
import { closeSession } from '../api';
import { ConfirmButton } from './ConfirmButton';
import { VoiceToggle } from '../views/VoiceScreen';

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
  const route = useStore((s) => s.route);
  const kiosk = useStore((s) => s.kiosk);
  const [fs, setFs] = useState(false);
  const mode = modeOf(route.mode);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.key === 'f' && !e.metaKey && !e.ctrlKey) toggleFullscreen();
    };
    const onFs = () => setFs(!!document.fullscreenElement);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs); };
  }, []);

  const status = conn !== 'open' ? 'server offline' : live ? `live · ${pps} pkt/s · ${lag} ms` : 'waiting for game';
  const dot = conn !== 'open' ? 'bad' : live ? 'ok' : 'warn';

  return (
    <header className="topbar">
      <button className="brand" onClick={goHome} title="Home menu"><span className="brand-mark" />F1 25 <b>TELEMETRY</b></button>
      <nav className="tabs" aria-label="Mode">
        {MODES.map((m) => (
          <button key={m.id} className={`tab ${route.mode === m.id ? 'active' : ''}`} onClick={() => go(m.id, m.screens[0].id)}>{m.label}</button>
        ))}
      </nav>
      {mode && mode.screens.length > 1 && (
        <nav className="tabs sub" aria-label="Screen">
          {mode.screens.map((s) => (
            <button key={s.id} className={`tab ${route.screen === s.id ? 'active' : ''}`} title={s.desc} onClick={() => go(mode.id, s.id)}>{s.label}</button>
          ))}
        </nav>
      )}
      <div className="topbar-info">
        <Suggest />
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
        <span className="muted mono status-text" title="Packets per second from the game · delay from server to screen">{status}</span>
        <button className={`btn ${kiosk ? 'active' : ''}`} onClick={() => setKiosk(!kiosk)}
          title={`Kiosk (this device only): hide this bar on dash screens${screenOf(route)?.dash ? '' : ' (' + (kiosk ? 'on' : 'off') + ')'}. Tap the top-left corner or press Esc to bring it back.`}>
          Kiosk {kiosk ? 'on' : 'off'}
        </button>
        <VoiceToggle />
        <button className="btn" onClick={toggleFullscreen} title="Toggle fullscreen (F)">{fs ? 'Exit full' : 'Fullscreen'}</button>
      </div>
    </header>
  );
}

/** "Race session detected: open Race?" when the game's session doesn't match the mode. Never switches by itself. */
function Suggest() {
  const uid = useStore((s) => s.snap?.sessionUID);
  const type = useStore((s) => s.snap?.session?.sessionType);
  const live = useStore((s) => s.snap?.live ?? false);
  const route = useStore((s) => s.route);
  const [dismissed, setDismissed] = useState('');
  const want = live && type != null ? modeForSession(type) : null;
  const liveMode = route.mode === 'practice' || route.mode === 'trial' || route.mode === 'race';
  const key = `${uid}:${want}`;
  if (!want || !liveMode || want === route.mode || dismissed === key) return null;
  const m = modeOf(want)!;
  return (
    <span className="chip suggest">
      <button onClick={() => go(want, m.screens[0].id)} title={`Switch to ${m.label}`}>
        {SESSION_TYPES[type!] ?? 'Session'} detected → open {m.label}?
      </button>
      <button className="x" onClick={() => setDismissed(key)} title="Dismiss" aria-label="Dismiss">×</button>
    </span>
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
