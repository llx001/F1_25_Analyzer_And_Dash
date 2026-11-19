// Playback clock for the Compare view: t = ms into the lap, shared by charts, map and readouts.
import { create } from 'zustand';

interface Playback { t: number; playing: boolean; speed: number; duration: number; }
export const usePlayback = create<Playback>(() => ({ t: 0, playing: false, speed: 1, duration: 0 }));

let raf = 0, last = 0;
function tick(now: number) {
  const s = usePlayback.getState();
  if (!s.playing) { raf = 0; return; }
  const t = s.t + (now - last) * s.speed;
  last = now;
  if (t >= s.duration) { usePlayback.setState({ t: s.duration, playing: false }); raf = 0; return; }
  usePlayback.setState({ t });
  raf = requestAnimationFrame(tick);
}

export function play() {
  const s = usePlayback.getState();
  if (!s.duration) return;
  usePlayback.setState({ playing: true, t: s.t >= s.duration ? 0 : s.t });
  last = performance.now();
  if (!raf) raf = requestAnimationFrame(tick);
}
export const pause = () => usePlayback.setState({ playing: false });
export const toggle = () => (usePlayback.getState().playing ? pause() : play());
export const seek = (t: number) => usePlayback.setState((s) => ({ t: Math.max(0, Math.min(s.duration, t)) }));
export const setSpeed = (speed: number) => usePlayback.setState({ speed });
export const setDuration = (duration: number) =>
  usePlayback.setState((s) => ({ duration, t: Math.min(s.t, duration) }));
