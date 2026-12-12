// Picks the reference lap for the live traces and delta: the previous lap, my best lap,
// the session's fastest lap, or any stored lap of any car.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { laps } from '../laps';
import { fetchTrace } from '../api';
import { fmtLap } from '../format';
import { scaleTrace, shapeLap, targetOf, useTargetCfg } from '../target';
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
  fallback?: 'last' | 'best' | 'session' | 'target';
}

/** Selectors on screen right now. The voice engineer only loads its own reference when there is none. */
let mounted = 0;
export const selectorsMounted = () => mounted;

/** Keep laps' reference on the lap `mode` names (last, best, session or c:car:lap). */
export function useReference(mode: string, enabled = true) {
  const meta = useStore((s) => s.liveMeta);
  const cfg = useTargetCfg();
  const target = useMemo(() => {
    if (mode !== 'target') return resolve(mode, meta);
    // Target pace: the clean lap closest to the target, stretched to the target time.
    const me = meta?.cars.find((c) => c.isPlayer);
    const t = me && targetOf(me.laps, cfg);
    const lap = me && t ? shapeLap(me.laps, t) : undefined;
    if (me && t && lap) return { car: me.idx, lap: lap.lap, label: `Target ${fmtLap(t.ms)}`, scaleTo: Math.round(t.ms) };
    const best = resolve('best', meta); // no clean laps yet (lap 1, 2): use the best lap meanwhile
    return best && { ...best, label: `${best.label} · no target yet` };
  }, [mode, meta, cfg]);
  useEffect(() => { if (enabled) laps.followLastLap = mode === 'last'; }, [mode, enabled]);
  useEffect(() => {
    if (!enabled || !meta || !target) return;
    let cancelled = false;
    const scaleTo = 'scaleTo' in target ? target.scaleTo : 0;
    fetchTrace(meta.uid, target.car, target.lap)
      .then((tr) => { if (!cancelled) laps.setRef(scaleTo ? scaleTrace(tr, scaleTo) : tr, target.label); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled, meta?.uid, target?.car, target?.lap, target?.label]);
}

export const readRefMode = (storageKey: string, fallback: string) => {
  try { return localStorage.getItem(storageKey) ?? fallback; } catch { return fallback; }
};

export function RefSelector({ storageKey = 'refMode', fallback = 'last' }: Props) {
  const meta = useStore((s) => s.liveMeta);
  const [mode, setMode] = useState(() => readRefMode(storageKey, fallback));
  useReference(mode);
  useEffect(() => { mounted++; return () => { mounted--; }; }, []);
  useEffect(() => {
    try { localStorage.setItem(storageKey, mode.includes(':') ? fallback : mode); } catch { /* ignore */ }
  }, [mode, storageKey, fallback]);

  const cars = meta?.cars.filter((c) => c.laps.some((l) => l.hasTrace)) ?? [];

  return (
    <select className="select" value={mode} onChange={(e) => setMode(e.target.value)} title="Reference lap">
      <option value="last">Previous lap</option>
      <option value="best">My best lap</option>
      <option value="session">Session fastest</option>
      <option value="target">Target pace</option>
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
