// Trial: a view for time trial and hotlapping. Everything is measured against one reference lap
// (your personal best by default): live delta and predicted lap time, sector times with your best
// sectors and the ideal lap, the next corner with the reference braking point, per-corner time
// gained/lost as you drive through them, and a breakdown of where the last lap was won or lost.
import { useStore } from '../store';
import { laps } from '../laps';
import { deltaTrend, trial, why, type CornerResult } from '../trial';
import { fmtDelta, fmtLap, fmtSector } from '../format';
import { Plot, kmFmt, type PlotProps } from '../components/Plot';
import { RefSelector } from '../components/RefSelector';
import { subscribeLive } from '../components/Traces';
import type { LapRecord, LapData, SessionMeta } from '../../../shared/types';

const DELTA_SCALE = 0.5; // s at full bar
const label = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-muted';
const card = 'rounded-xl border border-border bg-panel p-3 min-h-0 min-w-0';
const cls = (d: number | null | undefined) => (d == null ? '' : d <= 0 ? 'text-pos' : 'text-neg');

export function Trial() {
  const snap = useStore((s) => s.snap);
  const meta = useStore((s) => s.liveMeta);
  const l = snap?.player.lap;

  if (!snap || !l) {
    return <main className="grid place-items-center text-muted text-lg">Waiting for the game… get out on track.</main>;
  }

  const delta = laps.liveDelta();
  const refMs = trial.refTrace?.timeMs ?? 0;
  const predicted = delta != null && refMs > 0 ? refMs + delta * 1000 : null;
  const trend = deltaTrend();

  return (
    <main className="flex min-h-0 flex-col gap-2 overflow-auto p-2">
      <section className={`${card} grid shrink-0 items-center gap-x-6 gap-y-3 md:grid-cols-[1fr_1.6fr_1fr]`}>
        <div>
          <div className={label}>
            Lap {l.currentLapNum}{l.currentLapInvalid ? <span className="ml-2 text-neg">INVALID</span> : null}
          </div>
          <div className={`font-mono text-[clamp(2.5rem,5vw,4.5rem)] font-bold leading-none ${l.currentLapInvalid ? 'text-neg' : ''}`}>
            {fmtLap(l.currentLapTimeMs)}
          </div>
          <div className="mt-1 text-sm text-muted">
            Best <span className="font-mono text-best">{fmtLap(snap.player.bestLapTimeMs)}</span>
            {l.lastLapTimeMs > 0 && <> · Last <span className="font-mono text-text">{fmtLap(l.lastLapTimeMs)}</span></>}
          </div>
        </div>

        <div className="text-center">
          <div className={label}>Δ vs {laps.refLabel || 'reference'}</div>
          <div className={`font-mono text-[clamp(3.5rem,8vw,7rem)] font-bold leading-none ${cls(delta)}`}>{fmtDelta(delta)}</div>
          <DeltaBar delta={delta} />
          <Trend trend={trend} />
        </div>

        <div className="md:text-right">
          <div className={label}>Predicted lap</div>
          <div className={`font-mono text-[clamp(2rem,3.6vw,3.2rem)] font-bold leading-none ${cls(delta)}`}>
            {predicted != null ? fmtLap(predicted) : '–:––.–––'}
          </div>
          <div className="mt-2 flex items-center gap-2 md:justify-end">
            <span className="text-xs text-muted">Reference</span>
            <RefSelector storageKey="trialRefMode" fallback="best" />
          </div>
          <div className="mt-1 text-xs text-muted">
            {refMs > 0 ? <>{laps.refLabel} · <span className="font-mono">{fmtLap(refMs)}</span></> : 'No reference lap yet: finish a valid lap'}
          </div>
        </div>
      </section>

      <div className="grid shrink-0 grid-cols-1 gap-2 xl:grid-cols-[1.15fr_1fr_1fr]">
        <Sectors l={l} meta={meta} />
        <NextCorner dist={l.lapDistance} />
        <LastLap />
      </div>

      <CornerStrip dist={l.lapDistance} />

      <section className={`${card} flex min-h-[300px] flex-1 flex-col`}>
        <div className={label}>Delta, speed and pedals · solid = this lap, dashed = reference · corner apexes marked</div>
        <Charts />
      </section>
    </main>
  );
}

// ---------------------------------------------------------------- delta

function DeltaBar({ delta }: { delta: number | null }) {
  const w = delta == null ? 0 : Math.min(1, Math.abs(delta) / DELTA_SCALE) * 50;
  return (
    <div className="relative mx-auto mt-3 h-3 w-full max-w-xl rounded bg-white/5">
      <div className="absolute left-1/2 top-[-3px] h-[18px] w-px bg-white/30" />
      {delta != null && (
        <div className={`absolute top-0 h-full rounded ${delta <= 0 ? 'right-1/2 bg-pos' : 'left-1/2 bg-neg'}`} style={{ width: `${w}%` }} />
      )}
    </div>
  );
}

function Trend({ trend }: { trend: number | null }) {
  if (trend == null) return <div className="mt-1 h-5 text-xs text-muted">&nbsp;</div>;
  const quiet = Math.abs(trend) < 0.005;
  return (
    <div className={`mt-1 h-5 font-mono text-xs ${quiet ? 'text-muted' : cls(trend)}`}>
      {quiet ? '■ holding' : trend < 0 ? '▼ gaining' : '▲ losing'} {fmtDelta(trend)} s over the last 100 m
    </div>
  );
}

// ---------------------------------------------------------------- sectors

const sectorsOf = (r: LapRecord) => [r.s1, r.s2, r.s3];

function Sectors({ l, meta }: { l: LapData; meta: SessionMeta | null }) {
  const me = meta?.cars.find((c) => c.isPlayer);
  const done = me?.laps.filter((r) => r.timeMs > 0 && r.s1 > 0 && r.s2 > 0 && r.s3 > 0) ?? [];
  const valid = done.filter((r) => r.valid);
  const best = [0, 1, 2].map((i) => Math.min(...valid.map((r) => sectorsOf(r)[i]), Infinity)).map((v) => (isFinite(v) ? v : 0));
  const ideal = best.every((v) => v > 0) ? best[0] + best[1] + best[2] : 0;
  const pb = me?.laps.find((r) => r.lap === me.bestLap);
  const ref = trial.refTrace;
  const refRec = ref && meta?.uid === ref.uid ? meta.cars.find((c) => c.idx === ref.car)?.laps.find((r) => r.lap === ref.lap) : undefined;
  const refS = refRec && refRec.s1 > 0 ? sectorsOf(refRec) : null;

  // the lap in progress: finished sectors, then the running one
  const nowS: (number | null)[] = [
    l.sector >= 1 ? l.sector1Ms : null,
    l.sector >= 2 ? l.sector2Ms : null,
    null,
  ];
  const running = l.sector === 0 ? l.currentLapTimeMs : l.sector === 1 ? l.currentLapTimeMs - l.sector1Ms : l.currentLapTimeMs - l.sector1Ms - l.sector2Ms;

  // plain: no purple/green/red (invalid laps)
  const cell = (ms: number | null, i: number, plain = false) => {
    const refMs = refS?.[i] ?? 0;
    const isBest = ms != null && ms > 0 && best[i] > 0 && ms <= best[i];
    const color = ms == null || ms <= 0 ? 'text-muted' : plain ? '' : isBest ? 'text-best' : refMs > 0 ? (ms <= refMs ? 'text-pos' : 'text-neg') : '';
    return (
      <td key={i} className="px-2 py-1 text-right">
        <div className={color}>{ms != null && ms > 0 ? fmtSector(ms) : '––.–––'}</div>
        {!plain && refMs > 0 && ms != null && ms > 0 && <div className={`text-[10px] ${cls(ms - refMs)}`}>{fmtDelta((ms - refMs) / 1000)}</div>}
      </td>
    );
  };

  return (
    <section className={`${card} flex flex-col`}>
      <div className={`${label} mb-1`}>Sectors <span className="font-normal normal-case tracking-normal">· <span className="text-best">purple</span> = your best sector, green/red vs reference</span></div>
      <table className="w-full border-collapse font-mono text-xs tabular-nums">
        <thead className="text-[10px] uppercase tracking-wide text-muted">
          <tr className="border-b border-border">
            <th className="px-2 py-1 text-left font-semibold">&nbsp;</th>
            <th className="px-2 py-1 text-right font-semibold">S1</th>
            <th className="px-2 py-1 text-right font-semibold">S2</th>
            <th className="px-2 py-1 text-right font-semibold">S3</th>
            <th className="px-2 py-1 text-right font-semibold">Lap</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-white/5 bg-white/[0.03]">
            <td className="px-2 py-1 font-sans font-semibold">Lap {l.currentLapNum}</td>
            {[0, 1, 2].map((i) => (
              nowS[i] != null ? cell(nowS[i], i)
                : i === l.sector
                  ? <td key={i} className="px-2 py-1 text-right text-text/60">{fmtSector(running)}</td>
                  : <td key={i} className="px-2 py-1 text-right text-muted">––.–––</td>
            ))}
            <td className="px-2 py-1 text-right">{fmtLap(l.currentLapTimeMs)}</td>
          </tr>
          {refS && (
            <tr className="border-b border-white/5 text-muted">
              <td className="px-2 py-1 font-sans">Reference</td>
              {refS.map((v, i) => <td key={i} className="px-2 py-1 text-right">{fmtSector(v)}</td>)}
              <td className="px-2 py-1 text-right">{fmtLap(refRec!.timeMs)}</td>
            </tr>
          )}
          <tr className="border-b border-border">
            <td className="px-2 py-1 font-sans text-best">Best / ideal</td>
            {best.map((v, i) => <td key={i} className="px-2 py-1 text-right text-best">{fmtSector(v)}</td>)}
            <td className="px-2 py-1 text-right text-best" title="Sum of your best valid sectors">
              {fmtLap(ideal)}
              {ideal > 0 && pb && <div className="text-[10px] text-pos">{fmtDelta((ideal - pb.timeMs) / 1000)} vs PB</div>}
            </td>
          </tr>
          {done.slice(-5).reverse().map((r) => (
            <tr key={r.lap} className={`border-b border-white/5 ${r.valid ? '' : 'opacity-50'}`}>
              <td className="px-2 py-1 font-sans">L{r.lap}{!r.valid && <span className="ml-1 text-[10px] text-neg">inv</span>}{me?.bestLap === r.lap && <span className="ml-1 text-best">★</span>}</td>
              {sectorsOf(r).map((v, i) => cell(v, i, !r.valid))}
              <td className="px-2 py-1 text-right">
                <div className={me?.bestLap === r.lap ? 'text-best' : ''}>{fmtLap(r.timeMs)}</div>
                {pb && me?.bestLap !== r.lap && <div className="text-[10px] text-muted">{fmtDelta((r.timeMs - pb.timeMs) / 1000)}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!done.length && <div className="mt-2 text-xs text-muted">Sector times appear once a lap is finished.</div>}
    </section>
  );
}

// ---------------------------------------------------------------- next corner

function NextCorner({ dist }: { dist: number }) {
  const len = laps.trackLength;
  const up = len ? trial.upcoming(dist, len) : null;
  const k = up?.corner.id ?? -1;
  const ref = trial.refMetrics?.[k];
  const last = trial.lastLap?.results[k];
  // distance to the reference braking point, counting the wrap to the next lap
  const brakeDist = up && ref?.brakePoint != null ? up.toEntry + (ref.brakePoint - up.corner.entry) : null;
  const braking = !!up && brakeDist != null && brakeDist <= 0 && !up.inside;

  return (
    <section className={`${card} flex flex-col`}>
      <div className={label}>Next corner</div>
      {!up || !ref ? (
        <div className="mt-3 text-sm text-muted">Corners are detected on the reference lap. Pick or finish a lap with a stored trace.</div>
      ) : (
        <>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="font-mono text-5xl font-bold leading-none">{up.corner.name}</span>
            <span className="font-mono text-lg text-muted">{up.inside ? 'in the corner' : `${Math.max(0, Math.round(up.toEntry))} m`}</span>
          </div>
          {ref.brakePoint != null && !up.inside ? (
            <div className={`mt-2 rounded-lg px-3 py-2 text-center font-mono text-2xl font-bold ${braking ? 'bg-neg/20 text-neg' : 'bg-white/5'}`}>
              {braking ? 'BRAKE' : `brake in ${Math.max(0, Math.round(brakeDist!))} m`}
            </div>
          ) : (
            <div className="mt-2 rounded-lg bg-white/5 px-3 py-2 text-center font-mono text-lg text-muted">
              {up.corner.flat ? 'flat out' : up.inside ? 'apex → pick up the throttle' : 'no braking'}
            </div>
          )}
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Stat k="Reference brake" v={ref.brakeToApex != null ? `${Math.round(ref.brakeToApex)} m` : '–'} sub="before apex" />
            <Stat k="Min speed" v={`${Math.round(ref.minSpeed)}`} sub="km/h" />
            <Stat k="Pickup" v={ref.throttlePickup != null && ref.throttlePickup > 0 ? `${Math.round(ref.throttlePickup)} m` : '–'} sub="after min speed" />
          </dl>
          {last && (
            <div className="mt-3 border-t border-border pt-2 text-xs">
              <span className="text-muted">Last lap here: </span>
              <span className={`font-mono ${cls(last.dTimeMs)}`}>{fmtDelta(last.dTimeMs / 1000)}</span>
              <span className="text-muted"> {why(last)}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wide text-muted">{k}</dt>
      <dd className="font-mono text-xl font-semibold leading-tight">{v}</dd>
      <div className="text-[10px] text-muted">{sub}</div>
    </div>
  );
}

// ---------------------------------------------------------------- last lap breakdown

function LastLap() {
  const a = trial.lastLap;
  if (!a) {
    return (
      <section className={card}>
        <div className={label}>Last lap vs reference</div>
        <div className="mt-3 text-sm text-muted">After each lap this shows the corners where you gained or lost the most time, and why.</div>
      </section>
    );
  }
  const sum = a.results.reduce((t, r) => t + r.dTimeMs, 0);
  const top = [...a.results].sort((x, y) => Math.abs(y.dTimeMs) - Math.abs(x.dTimeMs)).slice(0, 6).filter((r) => Math.abs(r.dTimeMs) >= 10);
  const maxAbs = Math.max(50, ...top.map((r) => Math.abs(r.dTimeMs)));

  return (
    <section className={`${card} flex flex-col`}>
      <div className={label}>
        Lap {a.num} vs reference{a.invalid && <span className="ml-2 text-neg">INVALID</span>}
      </div>
      <div className="mt-1 flex items-baseline gap-3">
        <span className="font-mono text-2xl font-bold">{fmtLap(a.timeMs)}</span>
        {a.deltaMs != null && <span className={`font-mono text-lg ${cls(a.deltaMs)}`}>{fmtDelta(a.deltaMs / 1000)}</span>}
      </div>
      {a.deltaMs != null && a.complete && (
        <div className="text-xs text-muted">
          corners <span className={`font-mono ${cls(sum)}`}>{fmtDelta(sum / 1000)}</span> · rest of lap{' '}
          <span className={`font-mono ${cls(a.deltaMs - sum)}`}>{fmtDelta((a.deltaMs - sum) / 1000)}</span>
        </div>
      )}
      <ul className="mt-2 flex flex-col gap-1.5">
        {top.map((r) => (
          <li key={r.corner.id} className="grid grid-cols-[2.2rem_4.2rem_1fr] items-center gap-2 text-xs">
            <span className="font-semibold">{r.corner.name}</span>
            <span className={`font-mono ${cls(r.dTimeMs)}`}>{fmtDelta(r.dTimeMs / 1000)}</span>
            <span className="min-w-0">
              <span className="relative block h-1 rounded bg-white/5">
                <span className={`absolute top-0 h-1 rounded ${r.dTimeMs > 0 ? 'left-0 bg-neg' : 'left-0 bg-pos'}`}
                  style={{ width: `${(Math.abs(r.dTimeMs) / maxAbs) * 100}%` }} />
              </span>
              <span className="block truncate text-[11px] text-muted">{why(r) || '—'}</span>
            </span>
          </li>
        ))}
        {!a.complete && <li className="text-[11px] text-muted">Part of this lap wasn't recorded, so only the corners with data are listed.</li>}
        {!top.length && <li className="text-xs text-muted">Within 0.01 s of the reference in every corner.</li>}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- live corner strip

/** Fill colour for a corner delta: red = lost time, green = gained, stronger with size. */
function tint(ms: number): string {
  const a = Math.min(0.6, Math.abs(ms) / 250);
  return ms > 0 ? `rgba(239,68,68,${a})` : `rgba(34,197,94,${a})`;
}

function CornerStrip({ dist }: { dist: number }) {
  const corners = trial.corners;
  if (!corners.length) return null;
  const up = trial.upcoming(dist, laps.trackLength);
  const byId = new Map<number, CornerResult>(trial.live.map((r) => [r.corner.id, r]));
  const lastRes = trial.live.at(-1);

  return (
    <section className={`${card} shrink-0`}>
      <div className="mb-1 flex items-baseline justify-between">
        <div className={label}>This lap, corner by corner <span className="font-normal normal-case tracking-normal">· time gained (green) or lost (red) vs reference</span></div>
        {lastRes && (
          <div className="text-xs">
            <span className="font-semibold">{lastRes.corner.name}</span>{' '}
            <span className={`font-mono ${cls(lastRes.dTimeMs)}`}>{fmtDelta(lastRes.dTimeMs / 1000)}</span>{' '}
            <span className="text-muted">{why(lastRes)}</span>
          </div>
        )}
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${corners.length}, minmax(0, 1fr))` }}>
        {corners.map((c) => {
          const r = byId.get(c.id);
          const next = up?.corner.id === c.id;
          return (
            <div key={c.id} title={r ? `${c.name}: ${why(r) || 'same as reference'}` : c.name}
              className={`rounded px-1 py-1.5 text-center ${next ? 'ring-1 ring-white/60' : ''}`}
              style={{ background: r ? tint(r.dTimeMs) : 'rgba(255,255,255,0.04)' }}>
              <div className="text-[10px] font-semibold text-text/80">{c.name}</div>
              <div className={`font-mono text-[11px] ${r ? '' : 'text-muted'}`}>
                {r ? `${r.dTimeMs >= 0 ? '+' : '−'}${(Math.abs(r.dTimeMs) / 1000).toFixed(2)}` : '·'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- charts

const C = { speed: '#38bdf8', throttle: '#22c55e', brake: '#ef4444', delta: '#eab308' };
const REF = '66';

type Def = Pick<PlotProps, 'title' | 'series' | 'yRange'> & { data: () => (number | null)[][]; weight: number };

const CHARTS: Def[] = [
  {
    title: 'Delta vs ref (s)', weight: 1.2,
    series: [{ stroke: C.delta, width: 1.6, fill: 'rgba(234,179,8,0.08)' }],
    data: () => [laps.deltaSeries()],
  },
  {
    title: 'Speed km/h', weight: 1.6,
    series: [{ stroke: C.speed, width: 1.6 }, { stroke: C.speed + REF, width: 1, dash: [4, 3] }],
    data: () => [laps.cur.speed, laps.ref.speed],
  },
  {
    title: 'Throttle / Brake %', weight: 1,
    series: [
      { stroke: C.throttle, width: 1.4 }, { stroke: C.brake, width: 1.4 },
      { stroke: C.throttle + REF, width: 1, dash: [4, 3] }, { stroke: C.brake + REF, width: 1, dash: [4, 3] },
    ],
    data: () => [laps.cur.throttle, laps.cur.brake, laps.ref.throttle, laps.ref.brake],
    yRange: [-2, 102],
  },
];

function Charts() {
  return (
    <div className="mt-1 grid min-h-0 flex-1 gap-1" style={{ gridTemplateRows: CHARTS.map((c) => `${c.weight}fr`).join(' ') }}>
      {CHARTS.map((c) => (
        <Plot
          key={c.title}
          title={c.title}
          series={c.series}
          yRange={c.yRange}
          getData={() => [laps.x, ...c.data()]}
          xRange={() => [0, laps.trackLength || 5000]}
          xFmt={kmFmt}
          markers={() => [
            ...trial.corners.map((k) => ({ x: k.apex, color: 'rgba(255,255,255,0.18)', dashed: true, label: k.name })),
            ...(laps.dist >= 0 ? [{ x: laps.dist, color: 'rgba(255,255,255,0.5)' }] : []),
          ]}
          subscribe={subscribeLive}
          syncKey="trial"
        />
      ))}
    </div>
  );
}
