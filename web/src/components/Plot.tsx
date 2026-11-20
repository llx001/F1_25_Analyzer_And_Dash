// Thin uPlot wrapper. The chart is created once per mount; data/markers are pulled through
// callbacks (kept in a ref) so parents can drive redraws without React re-renders.
// Change `key` on the component to rebuild it with new series.
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';

export const PLOT_COLORS = {
  grid: 'rgba(255,255,255,0.06)', axis: '#6b7280',
};

/** Vertical line at x. dashed + label are used for static annotations such as corner apices. */
export interface Marker { x: number; color: string; dashed?: boolean; label?: string; }

export interface PlotProps {
  title?: string;
  series: uPlot.Series[];
  /** Full aligned data: [x, ...ys] */
  getData: () => (number | null)[][];
  xRange: () => [number, number];
  yRange?: [number, number];
  markers?: () => Marker[];
  /** Register for updates. Call update(true) for new data, update(false) to just redraw markers. */
  subscribe?: (update: (dataChanged: boolean) => void) => () => void;
  onClickX?: (x: number) => void;
  xFmt?: (v: number) => string;
  yFmt?: (v: number) => string;
  syncKey?: string;
}

export const kmFmt = (m: number) => `${(m / 1000).toFixed(1)}k`;

export function Plot(props: PlotProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = wrap.current!;
    const p = live.current;
    const axis: uPlot.Axis = {
      stroke: PLOT_COLORS.axis, grid: { stroke: PLOT_COLORS.grid, width: 1 },
      ticks: { stroke: PLOT_COLORS.grid, width: 1 },
      font: '11px ui-monospace, SFMono-Regular, Menlo, monospace',
    };
    const opts: uPlot.Options = {
      width: Math.max(10, el.clientWidth),
      height: Math.max(10, el.clientHeight),
      legend: { show: false },
      cursor: { sync: p.syncKey ? { key: p.syncKey } : undefined, points: { size: 5 } },
      scales: {
        x: { time: false, range: () => live.current.xRange() },
        y: p.yRange ? { range: p.yRange } : { auto: true },
      },
      axes: [
        { ...axis, size: 22, values: (_u, v) => v.map((x) => (live.current.xFmt ?? String)(x)) },
        { ...axis, size: p.yFmt ? 58 : 42, values: p.yFmt ? (_u, v) => v.map((y) => p.yFmt!(y)) : undefined },
      ],
      series: [{}, ...p.series.map((s) => ({ spanGaps: true, points: { show: false }, ...s }))],
      hooks: {
        draw: [
          (u) => {
            const ms = live.current.markers?.() ?? [];
            const ctx = u.ctx;
            ctx.save();
            ctx.font = `${10 * devicePixelRatio}px ui-monospace, monospace`;
            for (const m of ms) {
              const x = u.valToPos(m.x, 'x', true);
              if (!isFinite(x)) continue;
              ctx.strokeStyle = m.color;
              ctx.lineWidth = (m.dashed ? 1 : 1.5) * devicePixelRatio;
              ctx.setLineDash(m.dashed ? [3 * devicePixelRatio, 3 * devicePixelRatio] : []);
              ctx.beginPath();
              ctx.moveTo(x, u.bbox.top);
              ctx.lineTo(x, u.bbox.top + u.bbox.height);
              ctx.stroke();
              if (m.label) {
                ctx.fillStyle = m.color;
                ctx.fillText(m.label, x + 3 * devicePixelRatio, u.bbox.top + 10 * devicePixelRatio);
              }
            }
            ctx.restore();
          },
        ],
      },
    };
    const u = new uPlot(opts, p.getData() as uPlot.AlignedData, el);

    const ro = new ResizeObserver(() =>
      u.setSize({ width: Math.max(10, el.clientWidth), height: Math.max(10, el.clientHeight) }));
    ro.observe(el);

    const onClick = () => {
      const left = u.cursor.left;
      if (left == null || left < 0 || !live.current.onClickX) return;
      live.current.onClickX(u.posToVal(left, 'x'));
    };
    u.over.addEventListener('click', onClick);

    const unsub = p.subscribe?.((dataChanged) => {
      if (dataChanged) u.setData(live.current.getData() as uPlot.AlignedData);
      else u.redraw(false, false);
    });

    return () => { unsub?.(); ro.disconnect(); u.destroy(); };
  }, []);

  return (
    <div className="trace">
      {props.title && <div className="trace-title">{props.title}</div>}
      <div className={`trace-plot ${props.onClickX ? 'clickable' : ''}`} ref={wrap} />
    </div>
  );
}
