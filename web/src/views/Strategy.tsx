// Strategy: for now, the numbers the game already gives us (fuel, tyres, stops) and the lap history that
// phase 3 builds the pit-window planner on. Burn rates come from the per-lap strategy columns the server stores.
import { useStore } from '../store';
import { useTrack } from '../useTrack';
import { TYRES, FUEL_MIX } from '../../../shared/constants';
import { fmtLap, wearColor } from '../format';
import { card, label } from '../ui/style';
import { Stat } from '../ui/Stat';
import type { LapRecord } from '../../../shared/types';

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

      <section className={`${card} min-h-0 flex-1 overflow-auto !p-0`}>
        <table className="sess-table">
          <thead>
            <tr><th className="num">Lap</th><th className="num">Time</th><th>Tyre</th><th className="num">Age</th><th className="num">Fuel kg</th>
              <th className="num">Wear %</th><th className="num">Pos</th><th /></tr>
          </thead>
          <tbody>
            {mine.length === 0 && <tr><td colSpan={8} className="text-muted">No completed laps yet.</td></tr>}
            {[...mine].reverse().map((x) => {
              const t = x.tyreVisual != null ? TYRES[x.tyreVisual] : undefined;
              return (
                <tr key={x.lap}>
                  <td className="num mono">{x.lap}</td>
                  <td className={`num mono ${x.valid ? '' : 'text-neg line-through'}`}>{fmtLap(x.timeMs)}</td>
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
