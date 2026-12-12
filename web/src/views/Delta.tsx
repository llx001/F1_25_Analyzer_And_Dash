// Delta: nothing but the live delta against the reference lap, huge, for a screen next to the wheel.
import { useStore } from '../store';
import { laps } from '../laps';
import { deltaTrend, trial } from '../trial';
import { fmtDelta, fmtLap } from '../format';
import { RefSelector } from '../components/RefSelector';
import { DeltaBar } from '../ui/DeltaBar';
import { Trend } from '../ui/Trend';
import { deltaCls, label } from '../ui/style';

const SCALE = 0.5; // s at full bar

export function Delta() {
  const snap = useStore((s) => s.snap);
  const l = snap?.player.lap;
  if (!snap || !l) {
    return <main className="grid place-items-center text-lg text-muted">Waiting for the game… get out on track.</main>;
  }
  const delta = laps.liveDelta();
  const refMs = trial.refTrace?.timeMs ?? 0;
  const predicted = delta != null && refMs > 0 ? refMs + delta * 1000 : null;

  return (
    <main className="flex min-h-0 flex-col items-center justify-center gap-4 overflow-hidden p-6 text-center">
      <div className={label}>
        Δ vs {laps.refLabel || 'reference'}
        {l.currentLapInvalid ? <span className="ml-3 text-neg">LAP INVALID</span> : null}
      </div>
      <div className={`font-mono text-[clamp(5rem,26vw,22rem)] font-extrabold leading-[0.9] ${deltaCls(delta)}`}>
        {fmtDelta(delta)}
      </div>
      <div className="w-full max-w-5xl">
        <DeltaBar delta={delta} scale={SCALE} size="xl" />
        <Trend trend={deltaTrend()} big />
      </div>
      <div className="grid w-full max-w-5xl grid-cols-3 gap-4 font-mono">
        <Tile k={`Lap ${l.currentLapNum}`} v={fmtLap(l.currentLapTimeMs)} cls={l.currentLapInvalid ? 'text-neg' : ''} />
        <Tile k="Predicted" v={predicted != null ? fmtLap(predicted) : '–:––.–––'} cls={deltaCls(delta)} />
        <Tile k="Best" v={fmtLap(snap.player.bestLapTimeMs)} cls="text-best" />
      </div>
      <div className="flex items-center gap-2 text-xs text-muted">
        Reference <RefSelector storageKey="trialRefMode" fallback="best" />
        {refMs > 0 ? <span className="font-mono">{fmtLap(refMs)}</span> : <span>no reference lap yet: finish a valid lap</span>}
      </div>
    </main>
  );
}

function Tile({ k, v, cls = '' }: { k: string; v: string; cls?: string }) {
  return (
    <div>
      <div className={label}>{k}</div>
      <div className={`text-[clamp(1.5rem,4.5vw,4rem)] font-bold leading-tight ${cls}`}>{v}</div>
    </div>
  );
}
