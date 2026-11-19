import type { CarLaps } from '../../../../shared/types';
import { Plot } from '../Plot';
import { A_COLOR, B_COLOR } from './colors';

/** Lap time per lap for A and B (valid laps only). Remounted by the parent when data changes. */
export function LapChart({ a, b }: { a?: CarLaps; b?: CarLaps }) {
  const max = Math.max(1, ...[...(a?.laps ?? []), ...(b?.laps ?? [])].map((l) => l.lap));
  const xs = Array.from({ length: max }, (_, i) => i + 1);
  const ys = (c?: CarLaps) =>
    xs.map((n) => { const l = c?.laps.find((x) => x.lap === n); return l?.valid && l.timeMs ? l.timeMs / 1000 : null; });
  const data = [xs, ys(a), ys(b)];
  const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

  return (
    <div className="panel lapchart">
      <div className="panel-title">Lap time trend <span className="muted small">valid laps</span></div>
      <Plot
        series={[
          { stroke: A_COLOR, width: 1.5, points: { show: true, size: 6, fill: A_COLOR } },
          { stroke: B_COLOR, width: 1.5, points: { show: true, size: 6, fill: B_COLOR } },
        ]}
        getData={() => data}
        xRange={() => [0.5, max + 0.5]}
        xFmt={(v) => (Number.isInteger(v) ? `L${v}` : '')}
        yFmt={fmt}
      />
    </div>
  );
}
