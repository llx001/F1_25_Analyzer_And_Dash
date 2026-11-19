import type { CarLaps, LapRecord } from '../../../../shared/types';
import { fmtDelta, fmtLap, fmtSector } from '../../format';
import { A_COLOR, B_COLOR } from './colors';

interface Props {
  a?: CarLaps; b?: CarLaps;
  lapA: number | null; lapB: number | null;
  onPickA: (lap: number) => void; onPickB: (lap: number) => void;
}

const bestSectors = (c?: CarLaps) => {
  const v = c?.laps.filter((l) => l.valid) ?? [];
  const min = (k: 's1' | 's2' | 's3') => Math.min(...v.map((l) => l[k]).filter((x) => x > 0));
  return { s1: min('s1'), s2: min('s2'), s3: min('s3') };
};

export function LapTable({ a, b, lapA, lapB, onPickA, onPickB }: Props) {
  const nums = [...new Set([...(a?.laps ?? []), ...(b?.laps ?? [])].map((l) => l.lap))].sort((x, y) => y - x);
  const bsA = bestSectors(a), bsB = bestSectors(b);

  return (
    <div className="panel laptable-panel">
      <div className="panel-title">Lap times <span className="muted small">click a lap to load its trace · ● = trace stored</span></div>
      <div className="laptable-scroll">
        <table className="laptable mono">
          <thead>
            <tr>
              <th />
              <th colSpan={4} style={{ color: A_COLOR }}>A · {a?.name ?? '–'}</th>
              <th colSpan={4} style={{ color: B_COLOR }}>B · {b?.name ?? '–'}</th>
              <th />
            </tr>
            <tr className="sub">
              <th>Lap</th>
              <th>S1</th><th>S2</th><th>S3</th><th>Time</th>
              <th>S1</th><th>S2</th><th>S3</th><th>Time</th>
              <th>Δ B–A</th>
            </tr>
          </thead>
          <tbody>
            {nums.map((n) => {
              const ra = a?.laps.find((l) => l.lap === n), rb = b?.laps.find((l) => l.lap === n);
              const d = ra?.timeMs && rb?.timeMs ? (rb.timeMs - ra.timeMs) / 1000 : null;
              return (
                <tr key={n}>
                  <td className="muted">{n}</td>
                  <Cells r={ra} bestLap={a?.bestLap} bs={bsA} selected={lapA === n} color={A_COLOR} onPick={onPickA} />
                  <Cells r={rb} bestLap={b?.bestLap} bs={bsB} selected={lapB === n} color={B_COLOR} onPick={onPickB} />
                  <td className={d == null ? 'muted' : d > 0 ? 'neg' : 'pos'}>{d == null ? '' : fmtDelta(d)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cells({ r, bestLap, bs, selected, color, onPick }: {
  r?: LapRecord; bestLap?: number; bs: { s1: number; s2: number; s3: number };
  selected: boolean; color: string; onPick: (lap: number) => void;
}) {
  if (!r) return <><td /><td /><td /><td /></>;
  const sec = (k: 's1' | 's2' | 's3') => (
    <td className={r.valid && r[k] === bs[k] ? 'best' : ''}>{fmtSector(r[k])}</td>
  );
  const cls = [
    'lt-time', r.hasTrace ? 'pickable' : '', selected ? 'selected' : '',
    !r.valid ? 'invalid' : r.lap === bestLap ? 'best' : '',
  ].join(' ');
  return (
    <>
      {sec('s1')}{sec('s2')}{sec('s3')}
      <td
        className={cls}
        style={selected ? { boxShadow: `inset 0 0 0 1px ${color}`, background: `${color}22` } : undefined}
        onClick={r.hasTrace ? () => onPick(r.lap) : undefined}
        title={r.hasTrace ? 'Load this lap' : 'No telemetry trace stored for this lap'}
      >
        {r.hasTrace && <span className="dot" style={{ background: color }} />}
        {fmtLap(r.timeMs)}
      </td>
    </>
  );
}
