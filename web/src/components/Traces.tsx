import uPlot from 'uplot';
import { laps } from '../laps';
import { Plot, kmFmt, type PlotProps } from './Plot';
import { RefSelector } from './RefSelector';

const C = { speed: '#38bdf8', throttle: '#22c55e', brake: '#ef4444', gear: '#e5e7eb', delta: '#eab308' };
const REF = '66'; // hex alpha for reference-lap lines
const stepped = uPlot.paths.stepped!({ align: 1 });

type Def = Pick<PlotProps, 'title' | 'series' | 'yRange'> & { data: () => (number | null)[][] };

const CHARTS: Def[] = [
  {
    title: 'Speed km/h',
    series: [
      { stroke: C.speed, width: 1.6 },
      { stroke: C.speed + REF, width: 1, dash: [4, 3] },
    ],
    data: () => [laps.cur.speed, laps.ref.speed],
  },
  {
    title: 'Throttle / Brake %',
    series: [
      { stroke: C.throttle, width: 1.4 },
      { stroke: C.brake, width: 1.4 },
      { stroke: C.throttle + REF, width: 1, dash: [4, 3] },
      { stroke: C.brake + REF, width: 1, dash: [4, 3] },
    ],
    data: () => [laps.cur.throttle, laps.cur.brake, laps.ref.throttle, laps.ref.brake],
    yRange: [-2, 102],
  },
  {
    title: 'Gear',
    series: [
      { stroke: C.gear, width: 1.4, paths: stepped },
      { stroke: C.gear + REF, width: 1, dash: [4, 3], paths: stepped },
    ],
    data: () => [laps.cur.gear, laps.ref.gear],
    yRange: [0, 8.5],
  },
  {
    title: 'Delta vs ref (s)',
    series: [{ stroke: C.delta, width: 1.6, fill: 'rgba(234,179,8,0.08)' }],
    data: () => [laps.deltaSeries()],
  },
];

/** Redraw when new samples arrive, at most once per animation frame. */
export const subscribeLive: PlotProps['subscribe'] = (update) => {
  let raf = 0, lastV = -1;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (laps.version === lastV) return;
    lastV = laps.version;
    update(true);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
};

export function Traces() {
  return (
    <div className="panel traces">
      <div className="panel-title">
        Lap traces
        <span className="muted small">solid = current lap · dashed =</span>
        <RefSelector />
      </div>
      <div className="traces-stack">
        {CHARTS.map((c) => (
          <Plot
            key={c.title}
            title={c.title}
            series={c.series}
            yRange={c.yRange}
            getData={() => [laps.x, ...c.data()]}
            xRange={() => [0, laps.trackLength || 5000]}
            xFmt={kmFmt}
            markers={() => (laps.dist >= 0 ? [{ x: laps.dist, color: 'rgba(255,255,255,0.35)' }] : [])}
            subscribe={subscribeLive}
            syncKey="live"
          />
        ))}
      </div>
    </div>
  );
}
