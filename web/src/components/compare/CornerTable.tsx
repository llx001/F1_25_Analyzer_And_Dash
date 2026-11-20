// Corner-by-corner comparison of lap A and lap B: braking point, minimum speed, throttle pickup
// and the time each lap spent in the corner zone. Click a row to jump playback to the corner.
import type { Corner, CornerMetric } from '../../../../shared/corners';
import { fmtDelta } from '../../format';
import { A_COLOR, B_COLOR } from './colors';

interface Props {
  corners: Corner[];
  mA: CornerMetric[] | null; mB: CornerMetric[] | null;
  lapDeltaMs: number | null;
  refLabel: string;
  onPick: (c: Corner) => void;
}

const num = (v: number | null | undefined, digits = 0) => (v == null || !isFinite(v) ? '–' : v.toFixed(digits));

export function CornerTable({ corners, mA, mB, lapDeltaMs, refLabel, onPick }: Props) {
  if (!corners.length) {
    return <div className="panel flex-1 muted pad">No corners detected. Load a lap with a stored trace.</div>;
  }
  const deltas = corners.map((c) => (mA && mB ? mB[c.id].timeMs - mA[c.id].timeMs : null));
  const maxAbs = Math.max(1, ...deltas.map((d) => Math.abs(d ?? 0)));
  const top = new Set(
    deltas.map((d, i) => [Math.abs(d ?? 0), i] as const).sort((a, b) => b[0] - a[0]).slice(0, 3)
      .filter(([v]) => v >= 50).map(([, i]) => i),
  );
  const sum = deltas.every((d) => d != null) ? deltas.reduce((a, d) => a! + d!, 0)! : null;

  return (
    <div className="panel flex flex-col flex-1 min-h-0">
      <div className="panel-title">
        Corners <span className="muted small normal-case tracking-normal font-normal">
          detected on {refLabel} · click to jump · top line <span style={{ color: A_COLOR }}>A</span>, bottom{' '}
          <span style={{ color: B_COLOR }}>B</span>
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full border-collapse font-mono text-xs tabular-nums">
          <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wide text-muted">
            <tr className="border-b border-border">
              <th className="text-left px-1.5 py-1 font-semibold">Turn</th>
              <th className="text-right px-1.5 py-1 font-semibold" title="Metres before the apex where braking starts">Brake m</th>
              <th className="text-right px-1.5 py-1 font-semibold" title="Minimum speed in the corner">Min km/h</th>
              <th className="text-right px-1.5 py-1 font-semibold" title="Metres from the min-speed point to full throttle (≥90% held 15 m)">Pickup m</th>
              <th className="text-right px-1.5 py-1 font-semibold" title="Speed at the end of the corner zone">Exit km/h</th>
              <th className="text-right px-1.5 py-1 font-semibold">Time s</th>
              <th className="text-right px-1.5 py-1 font-semibold w-28">Δ B–A</th>
            </tr>
          </thead>
          <tbody>
            {corners.map((c, i) => {
              const a = mA?.[i], b = mB?.[i], d = deltas[i];
              const pair = (f: (m: CornerMetric) => number | null, digits = 0) => (
                <td className="text-right px-1.5 py-1 leading-tight">
                  <div style={{ color: A_COLOR }}>{a ? num(f(a), digits) : '–'}</div>
                  <div style={{ color: B_COLOR }}>{b ? num(f(b), digits) : '–'}</div>
                </td>
              );
              return (
                <tr key={c.id} onClick={() => onPick(c)}
                  className={`cursor-pointer border-b border-white/5 hover:bg-white/5 ${top.has(i) ? 'bg-white/[0.04]' : ''}`}>
                  <td className="px-1.5 py-1 font-sans">
                    <div className="font-semibold text-text">{c.name}{top.has(i) && <span className="ml-1 text-[9px] text-amber-400">●</span>}</div>
                    <div className="text-[10px] text-muted">{c.flat ? 'flat' : `${(c.apex / 1000).toFixed(2)} km`}{(a?.invalid || b?.invalid) && <span className="ml-1 text-neg">inv</span>}</div>
                  </td>
                  {pair((m) => m.brakeToApex)}
                  {pair((m) => m.minSpeed)}
                  {pair((m) => m.throttlePickup)}
                  {pair((m) => m.exitSpeed)}
                  {pair((m) => m.timeMs / 1000, 2)}
                  <td className="px-1.5 py-1">
                    <div className={`text-right ${d == null ? 'text-muted' : d > 0 ? 'text-neg' : 'text-pos'}`}>
                      {d == null ? '' : fmtDelta(d / 1000)}
                    </div>
                    {d != null && (
                      <div className="relative mt-0.5 h-1 rounded bg-white/5">
                        <div className={`absolute top-0 h-1 rounded ${d > 0 ? 'left-1/2 bg-neg' : 'right-1/2 bg-pos'}`}
                          style={{ width: `${(Math.abs(d) / maxAbs) * 50}%` }} />
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {sum != null && (
            <tfoot className="sticky bottom-0 bg-panel text-[11px]">
              <tr className="border-t border-border">
                <td colSpan={6} className="px-1.5 py-1 text-right text-muted font-sans">Σ corners</td>
                <td className={`px-1.5 py-1 text-right ${sum > 0 ? 'text-neg' : 'text-pos'}`}>{fmtDelta(sum / 1000)}</td>
              </tr>
              {lapDeltaMs != null && (
                <tr>
                  <td colSpan={6} className="px-1.5 py-0.5 text-right text-muted font-sans">rest of lap · lap total</td>
                  <td className="px-1.5 py-0.5 text-right text-muted">
                    {fmtDelta((lapDeltaMs - sum) / 1000)} · {fmtDelta(lapDeltaMs / 1000)}
                  </td>
                </tr>
              )}
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
