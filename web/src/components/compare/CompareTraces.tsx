import uPlot from 'uplot';
import type { LapTrace, TraceChannel } from '../../../../shared/types';
import type { Corner } from '../../../../shared/corners';
import { Plot, kmFmt, type Marker, type PlotProps } from '../Plot';
import { A_COLOR, B_COLOR } from './colors';
import { atTime, timeAtDist, type TimeIndex } from '../../trace';
import { seek, usePlayback } from '../../playback';

interface Props {
  trA: LapTrace | null; trB: LapTrace | null; ixA: TimeIndex | null; ixB: TimeIndex | null; corners: Corner[];
}

const CORNER_COLOR = 'rgba(156,163,175,0.35)';

const stepped = uPlot.paths.stepped!({ align: 1 });

const subscribePlayback: PlotProps['subscribe'] = (update) => usePlayback.subscribe(() => update(false));

export function CompareTraces({ trA, trB, ixA, ixB, corners }: Props) {
  const base = trA ?? trB;
  if (!base) return <div className="panel traces cmp-traces muted pad">Pick laps in the table to compare traces.</div>;

  const xs = Array.from({ length: base.n }, (_, i) => i * base.binM);
  const ch = (tr: LapTrace | null, c: TraceChannel) => tr?.ch[c] ?? new Array(base.n).fill(null);
  const delta = xs.map((_, i) => {
    const a = trA?.ch.time[i], b = trB?.ch.time[i];
    return a != null && b != null ? (b - a) / 1000 : null;
  });
  const lineA = { stroke: A_COLOR, width: 1.5 };
  const lineB = { stroke: B_COLOR, width: 1.5 };

  const charts: { title: string; series: uPlot.Series[]; data: (number | null)[][]; yRange?: [number, number] }[] = [
    { title: 'Speed km/h', series: [lineA, lineB], data: [ch(trA, 'speed'), ch(trB, 'speed')] },
    { title: 'Throttle %', series: [lineA, lineB], data: [ch(trA, 'throttle'), ch(trB, 'throttle')], yRange: [-2, 102] },
    { title: 'Brake %', series: [lineA, lineB], data: [ch(trA, 'brake'), ch(trB, 'brake')], yRange: [-2, 102] },
    {
      title: 'Gear',
      series: [{ ...lineA, paths: stepped }, { ...lineB, paths: stepped }],
      data: [ch(trA, 'gear'), ch(trB, 'gear')], yRange: [0, 8.5],
    },
    {
      title: 'Δ time B–A (s) · above 0 = B slower',
      series: [{ stroke: '#eab308', width: 1.6, fill: 'rgba(234,179,8,0.08)' }],
      data: [delta],
    },
  ];

  // Corner apices on every chart, names only on the top one.
  const markers = (labels: boolean) => {
    const t = usePlayback.getState().t;
    const out: Marker[] = corners.map((c) => ({ x: c.apex, color: CORNER_COLOR, dashed: true, label: labels ? c.name : undefined }));
    const pa = ixA && atTime(ixA, t), pb = ixB && atTime(ixB, t);
    if (pa) out.push({ x: pa.dist, color: A_COLOR });
    if (pb) out.push({ x: pb.dist, color: B_COLOR });
    return out;
  };
  const onClickX = (d: number) => { const ix = ixA ?? ixB; if (ix) seek(timeAtDist(ix, d)); };
  const key = `${trA?.car}-${trA?.lap}-${trB?.car}-${trB?.lap}-${corners.length}`;

  return (
    <div className="panel traces cmp-traces">
      <div className="traces-stack five">
        {charts.map((c, i) => (
          <Plot
            key={`${key}-${c.title}`}
            title={c.title}
            series={c.series}
            yRange={c.yRange}
            getData={() => [xs, ...c.data]}
            xRange={() => [0, xs.at(-1) ?? 5000]}
            xFmt={kmFmt}
            markers={() => markers(i === 0)}
            subscribe={subscribePlayback}
            onClickX={onClickX}
            syncKey="compare"
          />
        ))}
      </div>
    </div>
  );
}
