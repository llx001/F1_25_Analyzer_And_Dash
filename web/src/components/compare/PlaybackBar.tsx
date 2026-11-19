import { useEffect } from 'react';
import { seek, setSpeed, toggle, usePlayback } from '../../playback';
import { fmtLap } from '../../format';

const SPEEDS = [0.25, 0.5, 1, 2, 4];

export function PlaybackBar() {
  const { t, playing, speed, duration } = usePlayback();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      if (e.code === 'ArrowLeft') seek(usePlayback.getState().t - (e.shiftKey ? 5000 : 1000));
      if (e.code === 'ArrowRight') seek(usePlayback.getState().t + (e.shiftKey ? 5000 : 1000));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="panel playback">
      <button className="btn play" onClick={toggle} disabled={!duration} title="Play / pause (Space)">
        {playing ? '❚❚' : '▶'}
      </button>
      <button className="btn" onClick={() => seek(0)} disabled={!duration} title="Back to start">⏮</button>
      <span className="mono pb-time">{fmtLap(t)}</span>
      <input
        className="scrub" type="range" min={0} max={duration || 1} step={10} value={t}
        onChange={(e) => seek(Number(e.target.value))} disabled={!duration}
      />
      <span className="mono muted pb-time">{fmtLap(duration)}</span>
      <div className="speeds">
        {SPEEDS.map((s) => (
          <button key={s} className={`btn sm ${s === speed ? 'active' : ''}`} onClick={() => setSpeed(s)}>{s}×</button>
        ))}
      </div>
      <span className="muted small hint">Space play/pause · ←/→ seek · click a chart to jump</span>
    </div>
  );
}
