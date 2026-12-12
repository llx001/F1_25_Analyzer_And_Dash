// Strategy: for now, the numbers the game already gives us (fuel, tyres, stops) and the lap history that
// phase 3 builds the pit-window planner on. Burn rates come from the per-lap strategy columns the server stores.
import { useStore } from '../store';
import { useTrack } from '../useTrack';
import { TYRES, FUEL_MIX } from '../../../shared/constants';
import { useState } from 'react';
import { fmtDelta, fmtLap, wearColor } from '../format';
import { describe, excluded, setTargetCfg, targetOf, useTargetCfg, type TargetCfg } from '../target';
import { card, label } from '../ui/style';
import { Stat } from '../ui/Stat';
import type { LapRecord } from '../../../shared/types';

const WITHIN_S = 0.3; // "on target" band for the consistency score
const WEAR_LIMIT = 70; // % at which a tyre is "done" (rule of thumb until phase 3 learns it per compound)

/** Mean change per lap of a per-lap value, over the last `n` consecutive laps. Pit laps are skipped. */
function perLap(laps: LapRecord[], get: (l: LapRecord) => number | undefined, sign: 1 | -1, n = 4): number | null {
  const d: number[] = [];
  for (let i = laps.length - 1; i > 0 && d.length < n; i--) {
    const a = get(laps[i - 1]), b = get(laps[i]);
    if (a == null || b == null || laps[i].lap !== laps[i - 1].lap + 1 || laps[i].pitted || laps[i - 1].pitted) continue;
    const v = sign * (b - a);
    if (v > 0) d.push(v);
  }
  return d.length ? d.reduce((x, y) => x + y, 0) / d.length : null;
}

export function Strategy() {
  const snap = useStore((s) => s.snap);
  const cfg = useTargetCfg();
  const meta = useStore((s) => s.liveMeta);
  const track = useTrack(snap?.session?.trackId);
  const st = snap?.player.status, dmg = snap?.player.damage, l = snap?.player.lap, sess = snap?.session;
  if (!snap || !l) return <main className="grid place-items-center text-lg text-muted">Waiting for the game… get out on track.</main>;

  const mine = meta?.cars.find((c) => c.isPlayer)?.laps.filter((x) => x.timeMs > 0) ?? [];
  const total = sess && sess.totalLaps >= l.currentLapNum ? sess.totalLaps : 0;
  const left = total ? Math.max(0, total - l.currentLapNum + 1) : null;
  const burn = perLap(mine, (x) => x.fuelEnd, -1);
  const wearRate = perLap(mine, (x) => x.wearAvg, 1);
  const wears = dmg?.tyresWear ?? [0, 0, 0, 0];
  const avgWear = wears.reduce((a, b) => a + b, 0) / 4, worst = Math.max(...wears);
  const tyre = st ? TYRES[st.visualTyreCompound] : undefined;
  const fuelLaps = st && burn ? st.fuelInTank / burn : null;
  const tyreLaps = wearRate ? Math.max(0, (WEAR_LIMIT - worst) / wearRate) : null;
  const fuelShort = fuelLaps != null && left != null ? fuelLaps < left : false;

  return (
    <main className="flex min-h-0 flex-col gap-2 overflow-auto p-2">
      <div className="grid shrink-0 grid-cols-1 gap-2 lg:grid-cols-3">
        <section className={card}>
          <div className={label}>Fuel</div>
          <div className="font-mono text-4xl font-bold">{st ? st.fuelInTank.toFixed(1) : '–'}<span className="text-base text-muted"> kg</span></div>
          <div className="mt-1 text-sm text-muted">{st ? FUEL_MIX[st.fuelMix] ?? '' : ''} mix · game margin{' '}
            <span className="font-mono text-text">{st ? `${st.fuelRemainingLaps >= 0 ? '+' : ''}${st.fuelRemainingLaps.toFixed(2)} laps` : '–'}</span></div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Stat k="Burn / lap" v={burn ? `${burn.toFixed(2)} kg` : '–'} />
            <Stat k="Lasts" v={fuelLaps != null ? `${fuelLaps.toFixed(1)} laps` : '–'} cls={fuelShort ? 'text-neg' : ''} />
            <Stat k="Race left" v={left != null ? `${left} laps` : '–'} />
          </div>
        </section>

        <section className={card}>
          <div className="flex items-center gap-2">
            <span className={label}>Tyres</span>
            {tyre && <span className="font-mono text-lg font-bold" style={{ color: tyre.color }}>{tyre.label}</span>}
            <span className="text-sm text-muted">{st ? `${st.tyresAgeLaps} laps old` : ''}</span>
          </div>
          <div className="font-mono text-4xl font-bold" style={{ color: wearColor(worst) }}>{worst.toFixed(0)}<span className="text-base text-muted">% worst</span></div>
          <div className="mt-1 text-sm text-muted">average {avgWear.toFixed(0)}% · FL {wears[2].toFixed(0)} FR {wears[3].toFixed(0)} RL {wears[0].toFixed(0)} RR {wears[1].toFixed(0)}</div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Stat k="Wear / lap" v={wearRate ? `${wearRate.toFixed(1)}%` : '–'} />
            <Stat k={`To ${WEAR_LIMIT}%`} v={tyreLaps != null ? `${tyreLaps.toFixed(0)} laps` : '–'} />
            <Stat k="Stops" v={String(l.numPitStops)} />
          </div>
        </section>

        <section className={card}>
          <div className={label}>Pit stop</div>
          <div className="font-mono text-4xl font-bold">{track?.pitLossS ? `~${track.pitLossS}` : '–'}<span className="text-base text-muted"> s lost</span></div>
          <div className="mt-1 text-sm text-muted">
            {track ? `${track.name}: a normal stop in the pit lane, from the track database (approximate)` : 'Loading the track…'}
          </div>
          <div className="mt-2 text-sm text-muted">
            The pit window planner, undercut and safety-car calls come in the next phase. This page already stores
            what it will need: tyre, wear, fuel and position at the end of every lap.
          </div>
        </section>
      </div>

      <RacePace laps={mine} cfg={cfg} />

      <section className={`${card} min-h-[12rem] flex-1 overflow-auto !p-0`}>
        <table className="sess-table">
          <thead>
            <tr><th className="num">Lap</th><th className="num">Time</th><th className="num">Δ target</th><th>Tyre</th><th className="num">Age</th><th className="num">Fuel kg</th>
              <th className="num">Wear %</th><th className="num">Pos</th><th /></tr>
          </thead>
          <tbody>
            {mine.length === 0 && <tr><td colSpan={9} className="text-muted">No completed laps yet.</td></tr>}
            {[...mine].reverse().map((x) => {
              const t = x.tyreVisual != null ? TYRES[x.tyreVisual] : undefined;
              return (
                <tr key={x.lap}>
                  <td className="num mono">{x.lap}</td>
                  <td className={`num mono ${x.valid ? '' : 'text-neg line-through'}`}>{fmtLap(x.timeMs)}</td>
                  <TargetCell lap={x} laps={mine} cfg={cfg} />
                  <td>{t ? <span className="font-mono font-bold" style={{ color: t.color }}>{t.label}</span> : '–'}</td>
                  <td className="num mono">{x.tyreAge ?? '–'}</td>
                  <td className="num mono">{x.fuelEnd != null ? x.fuelEnd.toFixed(1) : '–'}</td>
                  <td className="num mono" style={{ color: x.wearAvg != null ? wearColor(x.wearAvg) : undefined }}>{x.wearAvg != null ? x.wearAvg.toFixed(0) : '–'}</td>
                  <td className="num mono">{x.position ?? '–'}</td>
                  <td>{x.pitted && <span className="pit">PIT</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </main>
  );
}

// ---------------------------------------------------------------- race pace and consistency

/** Δ of a lap against the target as it was before that lap, or why the lap doesn't count. */
function judge(x: LapRecord, laps: LapRecord[], cfg: TargetCfg) {
  const t = targetOf(laps, cfg, x.lap);
  const why = excluded(x, laps);
  const d = t ? (x.timeMs - t.ms) / 1000 : null;
  const outlier = !why && t && cfg.mode !== 'manual' && x.timeMs > t.ms * (1 + cfg.cutoffPct / 100);
  return { t, d, why: why || (outlier ? 'outlier' : '') };
}

const dCls = (d: number) => (d <= WITHIN_S ? (d <= -WITHIN_S ? 'text-best' : 'text-pos') : d > 1 ? 'text-neg' : 'text-amber-300');

function TargetCell({ lap, laps, cfg }: { lap: LapRecord; laps: LapRecord[]; cfg: TargetCfg }) {
  const { d, why } = judge(lap, laps, cfg);
  return (
    <td className="num mono">
      {d == null ? '–' : <span className={why ? 'text-muted' : dCls(d)}>{fmtDelta(d, 2)}</span>}
      {why && <span className="ml-1 text-[10px] text-muted">{why}</span>}
    </td>
  );
}

function parseLap(v: string): number {
  const m = v.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Math.round(((Number(m[1] ?? 0) * 60) + Number(m[2])) * 1000) : 0;
}

function RacePace({ laps, cfg }: { laps: LapRecord[]; cfg: TargetCfg }) {
  const now = targetOf(laps, cfg);
  const judged = laps.map((x) => ({ x, ...judge(x, laps, cfg) }));
  const counted = judged.filter((j) => !j.why && j.d != null);
  const within = counted.filter((j) => Math.abs(j.d!) <= WITHIN_S).length;
  const last = judged.at(-1);
  const [manual, setManual] = useState(cfg.manualMs ? fmtLap(cfg.manualMs) : '');
  const maxAbs = Math.max(1, ...judged.filter((j) => j.d != null).map((j) => Math.min(3, Math.abs(j.d!))));
  const modes: [TargetCfg['mode'], string][] = [['rolling', 'Rolling average'], ['stint', 'Stint average'], ['manual', 'Set a time']];

  return (
    <section className={`${card} grid shrink-0 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]`}>
      <div className="flex flex-col gap-2">
        <div className={label}>Race pace target <span className="font-normal normal-case tracking-normal">· what the delta, “Last” and the voice compare with in a race</span></div>
        <div className="flex flex-wrap gap-1">
          {modes.map(([m, txt]) => (
            <button key={m} className={`btn sm ${cfg.mode === m ? 'active' : ''}`} onClick={() => setTargetCfg({ mode: m })}>{txt}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          {cfg.mode === 'rolling' && (
            <label className="flex items-center gap-1">last
              <select className="select" value={cfg.n} onChange={(e) => setTargetCfg({ n: Number(e.target.value) })}>
                {[3, 5, 8, 10, 15].map((n) => <option key={n} value={n}>{n}</option>)}
              </select> clean laps
            </label>
          )}
          {cfg.mode !== 'manual' && (
            <label className="flex items-center gap-1">ignore laps more than
              <select className="select" value={cfg.cutoffPct} onChange={(e) => setTargetCfg({ cutoffPct: Number(e.target.value) })}>
                {[1, 1.5, 2, 3, 5].map((n) => <option key={n} value={n}>{n}%</option>)}
              </select> off the median
            </label>
          )}
          {cfg.mode === 'manual' && (
            <label className="flex items-center gap-1">target
              <input className="select w-28 font-mono" placeholder="1:24.500" value={manual}
                onChange={(e) => { setManual(e.target.value); const ms = parseLap(e.target.value); if (ms > 20000) setTargetCfg({ manualMs: ms }); }} />
            </label>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Stat k={`Target · ${describe(cfg)}`} v={now ? fmtLap(now.ms) : '–'} big />
          <Stat k="Spread σ" v={now && now.n > 1 ? `${(now.sd / 1000).toFixed(2)} s` : '–'} cls={now && now.sd > 500 ? 'text-amber-300' : ''} big />
          <Stat k="Last vs target" v={last?.d != null ? fmtDelta(last.d, 2) : '–'} cls={last?.d != null && !last.why ? dCls(last.d) : 'text-muted'} big />
          <Stat k={`Within ±${WITHIN_S}s`} v={counted.length ? `${Math.round((within / counted.length) * 100)}%` : '–'} big />
        </div>
        <div className="text-[11px] text-muted">
          Lap 1, in- and out-laps, invalid laps and safety-car laps never count. Each lap is judged against the target as
          it was before that lap. Counting now: {now?.laps.length ? now.laps.map((n) => `L${n}`).join(' ') : 'nothing yet'}.
        </div>
      </div>

      <div className="flex min-h-[9rem] flex-col">
        <div className={`${label} mb-1`}>Every lap vs target <span className="font-normal normal-case tracking-normal">· up = slower · grey = not counted</span></div>
        <div className="relative flex min-h-0 flex-1 items-stretch gap-[2px]">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-white/30" />
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/10" style={{ top: `${50 - (WITHIN_S / maxAbs) * 50}%` }} />
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/10" style={{ top: `${50 + (WITHIN_S / maxAbs) * 50}%` }} />
          {judged.map((j) => {
            const h = j.d == null ? 0 : (Math.min(3, Math.abs(j.d)) / maxAbs) * 50;
            const color = j.why || j.d == null ? 'bg-white/15' : j.d <= WITHIN_S ? (j.d <= -WITHIN_S ? 'bg-best' : 'bg-pos') : j.d > 1 ? 'bg-neg' : 'bg-amber-300';
            return (
              <div key={j.x.lap} className="relative min-w-[3px] flex-1" title={`L${j.x.lap} ${fmtLap(j.x.timeMs)}${j.d != null ? ` · ${fmtDelta(j.d, 2)} vs ${fmtLap(j.t!.ms)}` : ''}${j.why ? ` · ${j.why}` : ''}`}>
                <div className={`absolute inset-x-0 rounded-sm ${color}`} style={j.d != null && j.d > 0 ? { bottom: '50%', height: `${h}%` } : { top: '50%', height: `${h}%` }} />
              </div>
            );
          })}
          {!judged.length && <div className="m-auto text-sm text-muted">Laps appear here as you complete them.</div>}
        </div>
      </div>
    </section>
  );
}
