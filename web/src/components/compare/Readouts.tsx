import type { LapTrace } from '../../../../shared/types';
import { A_COLOR, B_COLOR } from './colors';
import { atTime, timeAtDist, type TimeIndex } from '../../trace';
import { usePlayback } from '../../playback';
import { fmtDelta, fmtLap } from '../../format';

interface Props {
  trA: LapTrace | null; trB: LapTrace | null; ixA: TimeIndex | null; ixB: TimeIndex | null;
  nameA: string; nameB: string;
}

export function Readouts({ trA, trB, ixA, ixB, nameA, nameB }: Props) {
  const t = usePlayback((s) => s.t);
  const pa = ixA && atTime(ixA, t), pb = ixB && atTime(ixB, t);
  // Time gap: how long after A did B reach A's current position
  const gap = pa && ixB ? (timeAtDist(ixB, pa.dist) - t) / 1000 : null;
  const distGap = pa && pb ? pa.dist - pb.dist : null;

  return (
    <div className="panel readouts">
      <div className="panel-title">At {fmtLap(t)}</div>
      <Car name={nameA} color={A_COLOR} tr={trA} bin={pa?.bin} dist={pa?.dist} />
      <Car name={nameB} color={B_COLOR} tr={trB} bin={pb?.bin} dist={pb?.dist} />
      <div className="readout-gap mono">
        <label>B vs A</label>
        <span className={gap == null ? '' : gap > 0 ? 'neg' : 'pos'}>{fmtDelta(gap)}s</span>
        <span className="muted">{distGap == null ? '' : `${Math.abs(Math.round(distGap))} m ${distGap >= 0 ? 'behind' : 'ahead'}`}</span>
      </div>
    </div>
  );
}

function Car({ name, color, tr, bin, dist }: { name: string; color: string; tr: LapTrace | null; bin?: number; dist?: number }) {
  const v = (c: 'speed' | 'gear' | 'throttle' | 'brake') => (tr && bin != null ? tr.ch[c][bin] : null);
  const gear = v('gear');
  return (
    <div className="readout" style={{ borderLeftColor: color }}>
      <div className="readout-name" style={{ color }}>{name}</div>
      {!tr ? <div className="muted small">no trace</div> : (
        <div className="readout-grid mono">
          <span><b>{v('speed') ?? '–'}</b><small> km/h</small></span>
          <span><b>{gear == null ? '–' : gear === 0 ? 'N' : gear < 0 ? 'R' : gear}</b><small> gear</small></span>
          <span className="pos">{Math.round(v('throttle') ?? 0)}%<small> thr</small></span>
          <span className="neg">{Math.round(v('brake') ?? 0)}%<small> brk</small></span>
          <span className="muted">{dist == null ? '' : `${Math.round(dist)} m`}</span>
        </div>
      )}
    </div>
  );
}
