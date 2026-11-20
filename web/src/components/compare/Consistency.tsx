// Lap-to-lap consistency of one driver per corner: spread (σ) of braking point, minimum speed,
// throttle pickup and corner time over all their stored laps, plus the average time lost
// against their own best pass through each corner.
import { useEffect, useMemo, useState } from 'react';
import { consistency, cornerMetrics, type Corner, type CornerMetric, type Stat } from '../../../../shared/corners';
import type { CarLaps } from '../../../../shared/types';
import { fetchTrace } from '../../api';
import { A_COLOR, B_COLOR } from './colors';

interface Props {
  uid: string;
  a?: CarLaps; b?: CarLaps;
  corners: Corner[];
  refLabel: string;
}

const BRAKE_SD_WARN = 10; // m

export function Consistency({ uid, a, b, corners, refLabel }: Props) {
  const [side, setSide] = useState<'A' | 'B'>('A');
  const [includeInvalid, setIncludeInvalid] = useState(false);
  const car = side === 'A' ? a : b;
  const color = side === 'A' ? A_COLOR : B_COLOR;
  const laps = useMemo(
    () => car?.laps.filter((l) => l.hasTrace && (includeInvalid || l.valid)).map((l) => l.lap) ?? [],
    [car, includeInvalid],
  );

  const [metrics, setMetrics] = useState<{ key: string; laps: CornerMetric[][] } | null>(null);
  const key = `${uid}/${car?.idx}/${laps.join(',')}/${corners.map((c) => c.entry).join(',')}`;
  useEffect(() => {
    if (!car || !corners.length) return;
    let cancelled = false;
    Promise.all(laps.map((lap) => fetchTrace(uid, car.idx, lap).catch(() => null))).then((trs) => {
      if (cancelled) return;
      const ms = trs.map((t) => t && cornerMetrics(t, corners)).filter((m): m is CornerMetric[] => !!m);
      setMetrics({ key, laps: ms });
    });
    return () => { cancelled = true; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = metrics?.key === key ? consistency(corners, metrics.laps) : null;
  const n = metrics?.key === key ? metrics.laps.length : 0;
  const sd = (s: Stat | null, digits = 0) => (s && s.n > 1 ? `±${s.sd.toFixed(digits)}` : '–');
  const mean = (s: Stat | null, digits = 0) => (s ? s.mean.toFixed(digits) : '–');
  const totalLoss = stats?.reduce((acc, s) => acc + s.meanLossMs, 0) ?? 0;

  return (
    <div className="panel flex flex-col flex-1 min-h-0">
      <div className="panel-title">
        Consistency
        <div className="ml-auto flex items-center gap-1 normal-case tracking-normal font-normal">
          {(['A', 'B'] as const).map((s) => (
            <button key={s} onClick={() => setSide(s)}
              className={`btn sm ${side === s ? 'active' : ''}`}
              style={side === s ? { borderColor: s === 'A' ? A_COLOR : B_COLOR } : undefined}>
              {s} · {(s === 'A' ? a : b)?.name ?? '–'}
            </button>
          ))}
          <label className="ml-2 flex items-center gap-1 text-[11px] text-muted">
            <input type="checkbox" checked={includeInvalid} onChange={(e) => setIncludeInvalid(e.target.checked)} />
            invalid laps
          </label>
        </div>
      </div>
      <div className="mb-1.5 text-[11px] text-muted">
        <span style={{ color }}>{car?.name ?? '–'}</span> · {n} lap{n === 1 ? '' : 's'} · corners from {refLabel} ·
        σ = lap-to-lap spread · <span className="text-amber-400">amber</span> = braking point varies more than {BRAKE_SD_WARN} m
      </div>
      {!corners.length ? (
        <div className="muted">No corners detected yet.</div>
      ) : n < 2 ? (
        <div className="muted">{stats ? 'Needs at least two stored laps for this driver.' : 'Loading laps…'}</div>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full border-collapse font-mono text-xs tabular-nums">
            <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wide text-muted">
              <tr className="border-b border-border">
                <th className="text-left px-1.5 py-1 font-semibold">Turn</th>
                <th className="text-right px-1.5 py-1 font-semibold" title="Mean brake point (m before apex) and spread">Brake m</th>
                <th className="text-right px-1.5 py-1 font-semibold">Min km/h</th>
                <th className="text-right px-1.5 py-1 font-semibold">Pickup m</th>
                <th className="text-right px-1.5 py-1 font-semibold">Time σ s</th>
                <th className="text-right px-1.5 py-1 font-semibold" title="Average time lost per lap vs this driver's best pass through the corner">Avg loss s</th>
              </tr>
            </thead>
            <tbody>
              {stats!.map((s) => {
                const bp = s.brakePoint && { ...s.brakePoint, mean: s.corner.apex - s.brakePoint.mean };
                const warn = (s.brakePoint?.sd ?? 0) > BRAKE_SD_WARN && (s.brakePoint?.n ?? 0) > 1;
                return (
                  <tr key={s.corner.id} className="border-b border-white/5">
                    <td className="px-1.5 py-1 font-sans font-semibold">{s.corner.name}</td>
                    <td className={`text-right px-1.5 py-1 ${warn ? 'text-amber-400' : ''}`}>
                      {mean(bp)} <span className="text-muted">{sd(s.brakePoint)}</span>
                    </td>
                    <td className="text-right px-1.5 py-1">{mean(s.minSpeed)} <span className="text-muted">{sd(s.minSpeed, 1)}</span></td>
                    <td className="text-right px-1.5 py-1">{mean(s.throttlePickup)} <span className="text-muted">{sd(s.throttlePickup)}</span></td>
                    <td className="text-right px-1.5 py-1">{s.time && s.time.n > 1 ? (s.time.sd / 1000).toFixed(3) : '–'}</td>
                    <td className={`text-right px-1.5 py-1 ${s.meanLossMs > 100 ? 'text-neg' : ''}`}>{(s.meanLossMs / 1000).toFixed(3)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 bg-panel text-[11px]">
              <tr className="border-t border-border">
                <td colSpan={5} className="px-1.5 py-1 text-right text-muted font-sans">avg lap vs best-of-each-corner</td>
                <td className="px-1.5 py-1 text-right text-neg">{(totalLoss / 1000).toFixed(3)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
