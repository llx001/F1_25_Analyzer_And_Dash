// Tower: the whole field, with gaps, tyres, pit state and each car's best lap.
import { useStore } from '../store';
import { SESSION_TYPES, TYRES, teamColor } from '../../../shared/constants';
import { fmtLap } from '../format';
import { card, label } from '../ui/style';
import type { CarSummary } from '../../../shared/types';

const NONE: CarSummary[] = []; // stable ref: zustand selectors must not return a new [] each call

const gap = (ms: number) => `+${(ms / 1000).toFixed(ms < 10000 ? 3 : 1)}`;

export function Tower() {
  const cars = useStore((s) => s.snap?.cars ?? NONE);
  const sess = useStore((s) => s.snap?.session);
  const meta = useStore((s) => s.liveMeta);
  const lapNum = cars.find((c) => c.isPlayer)?.lapNum ?? 0;
  const bestOf = (idx: number) => {
    const c = meta?.cars.find((x) => x.idx === idx);
    return c?.laps.find((l) => l.lap === c.bestLap)?.timeMs ?? 0;
  };
  const fastest = Math.min(...cars.map((c) => bestOf(c.idx) || Infinity));
  const total = sess && sess.totalLaps >= lapNum ? sess.totalLaps : 0;

  return (
    <main className="flex min-h-0 flex-col gap-2 overflow-auto p-2">
      <div className="flex shrink-0 items-baseline gap-4 px-1">
        <div className="text-lg font-bold">{SESSION_TYPES[sess?.sessionType ?? 0] ?? 'Standings'}</div>
        <div className="font-mono text-muted">{lapNum ? `Lap ${lapNum}${total ? ` / ${total}` : ''}` : ''}</div>
      </div>
      <section className={`${card} min-h-0 flex-1 overflow-auto !p-0`}>
        {!cars.length ? (
          <div className="p-4 text-muted">No cars yet. Standings appear once the game sends data.</div>
        ) : (
          <table className="sess-table tower">
            <thead>
              <tr>
                <th className="w-10 num">P</th><th>Driver</th><th className="num">Gap to leader</th><th className="num">Interval</th>
                <th className="num">Last lap</th><th className="num">Best lap</th><th>Tyre</th><th />
              </tr>
            </thead>
            <tbody>
              {cars.map((c) => {
                const tyre = TYRES[c.tyre];
                const best = bestOf(c.idx);
                return (
                  <tr key={c.idx} className={c.isPlayer ? 'me' : ''}>
                    <td className="num font-mono text-base font-bold">{c.position}</td>
                    <td>
                      <span className="mr-2 inline-block h-4 w-1 rounded align-middle" style={{ background: teamColor(c.teamId) }} />
                      <span className={c.isPlayer ? 'font-bold' : 'font-semibold'}>{c.name}</span>
                    </td>
                    <td className="num mono">{c.position === 1 ? 'Leader' : gap(c.deltaToLeaderMs)}</td>
                    <td className="num mono text-muted">{c.position === 1 ? '' : gap(c.deltaToCarInFrontMs)}</td>
                    <td className="num mono">{fmtLap(c.lastLapTimeMs)}</td>
                    <td className={`num mono ${best && best === fastest ? 'text-best' : ''}`}>{best ? fmtLap(best) : '–'}</td>
                    <td>
                      {tyre && <span className="font-mono font-bold" style={{ color: tyre.color }}>{tyre.label}</span>}
                      {tyre && <span className="ml-1 text-xs text-muted">{c.tyreAge}L</span>}
                    </td>
                    <td>{c.pitStatus > 0 && <span className="pit">{c.pitStatus === 1 ? 'PITTING' : 'IN PIT'}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <div className={`${label} shrink-0 px-1`}>Purple = fastest lap of the session so far</div>
    </main>
  );
}
