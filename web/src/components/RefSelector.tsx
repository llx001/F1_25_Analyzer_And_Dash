// Picks the reference lap for the live traces and delta: the previous lap, my best lap,
// the session's fastest lap, or any stored lap of any car.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { laps } from '../laps';
import { fetchTrace } from '../api';
import { fmtLap } from '../format';
import type { LapRecord, SessionMeta } from '../../../shared/types';

type Target = { car: number; lap: number; label: string } | null;


function resolve(mode: string, meta: SessionMeta | null): Target {
  if (!meta) return null;
  const me = meta.cars.find((c) => c.isPlayer);
  const traced = (c = me) => c?.laps.filter((l) => l.hasTrace) ?? [];
  const fastest = (ls: LapRecord[]): LapRecord | undefined =>
    ls.filter((l) => l.valid && l.timeMs > 0).sort((a, b) => a.timeMs - b.timeMs)[0];

  if (mode === 'last') {
    const l = traced().at(-1);
    return me && l ? { car: me.idx, lap: l.lap, label: `Lap ${l.lap}` } : null;
  }
  if (mode === 'best') {
    const l = fastest(traced());
    return me && l ? { car: me.idx, lap: l.lap, label: `My best (L${l.lap})` } : null;
  }
  if (mode === 'session') {
    let best: Target = null, bestMs = Infinity;
    for (const c of meta.cars) {
      const l = fastest(traced(c));
      if (l && l.timeMs < bestMs) { bestMs = l.timeMs; best = { car: c.idx, lap: l.lap, label: `${c.name} L${l.lap}` }; }
    }
    return best;
  }
  const [, car, lap] = mode.split(':').map(Number);
  const c = meta.cars.find((x) => x.idx === car);
  return c?.laps.some((l) => l.lap === lap && l.hasTrace)
    ? { car, lap, label: c.isPlayer ? `Lap ${lap}` : `${c.name} L${lap}` } : null;
}

interface Props {
  /** localStorage key for the remembered choice (each screen keeps its own). */
  storageKey?: string;
  /** Mode used until the user picks one. */
  fallback?: 'last' | 'best' | 'session';
}

export function RefSelector({ storageKey = 'refMode', fallback = 'last' }: Props) {
  const meta = useStore((s) => s.liveMeta);
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(storageKey) ?? fallback; } catch { return fallback; }
  });
  const target = useMemo(() => resolve(mode, meta), [mode, meta]);

  useEffect(() => {
    try { localStorage.setItem(storageKey, mode.includes(':') ? fallback : mode); } catch { /* ignore */ }
    laps.followLastLap = mode === 'last';
  }, [mode, storageKey, fallback]);

  useEffect(() => {
    if (!meta || !target) return;
    let cancelled = false;
    fetchTrace(meta.uid, target.car, target.lap)
      .then((tr) => { if (!cancelled) laps.setRef(tr, target.label); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [meta?.uid, target?.car, target?.lap, target?.label]);

  const cars = meta?.cars.filter((c) => c.laps.some((l) => l.hasTrace)) ?? [];

  return (
    <select className="select" value={mode} onChange={(e) => setMode(e.target.value)} title="Reference lap">
      <option value="last">Previous lap</option>
      <option value="best">My best lap</option>
      <option value="session">Session fastest</option>
      {cars.map((c) => (
        <optgroup key={c.idx} label={c.isPlayer ? `${c.name} (you)` : c.name}>
          {c.laps.filter((l) => l.hasTrace).map((l) => (
            <option key={l.lap} value={`c:${c.idx}:${l.lap}`}>
              L{l.lap} · {fmtLap(l.timeMs)}{l.valid ? '' : ' (invalid)'}{c.bestLap === l.lap ? ' ★' : ''}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
