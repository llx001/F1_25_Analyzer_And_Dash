import { useStore } from '../store';
import { laps } from '../laps';
import { fmtDelta, fmtLap, fmtSector } from '../format';

export function Timing() {
  const l = useStore((s) => s.snap?.player.lap);
  const best = useStore((s) => s.snap?.player.bestLapTimeMs ?? 0);
  const total = useStore((s) => s.snap?.session?.totalLaps ?? 0);
  const cars = useStore((s) => s.snap?.cars.length ?? 0);
  useStore((s) => s.snap?.t); // re-render each snapshot for live delta

  const delta = laps.liveDelta();
  const s3 = l && l.sector === 2 && l.sector1Ms && l.sector2Ms ? l.currentLapTimeMs - l.sector1Ms - l.sector2Ms : 0;

  return (
    <div className="panel timing">
      <Cell label="Position" value={l ? `P${l.carPosition}` : '–'} sub={cars ? `of ${cars}` : ''} big />
      <Cell label="Lap" value={l ? String(l.currentLapNum) : '–'} sub={total ? `of ${total}` : ''} big />
      <Cell
        label={l?.currentLapInvalid ? 'Current · INVALID' : 'Current'}
        value={fmtLap(l?.currentLapTimeMs)}
        cls={l?.currentLapInvalid ? 'neg' : ''}
        big
      />
      <Cell
        label={`Δ ${laps.refLabel || 'ref'}`}
        value={fmtDelta(delta)}
        cls={delta == null ? '' : delta <= 0 ? 'pos' : 'neg'}
        big
      />
      <Cell label="Last" value={fmtLap(l?.lastLapTimeMs)} />
      <Cell label="Best" value={fmtLap(best)} cls="best" />
      <Cell label="S1" value={fmtSector(l?.sector1Ms)} cls={l?.sector === 0 ? 'active' : ''} />
      <Cell label="S2" value={fmtSector(l && l.sector >= 1 ? l.sector2Ms : 0)} cls={l?.sector === 1 ? 'active' : ''} />
      <Cell label="S3" value={fmtSector(s3)} cls={l?.sector === 2 ? 'active' : ''} />
      <Cell label="To car ahead" value={l && l.carPosition > 1 ? fmtDelta(l.deltaToCarInFrontMs / 1000) : '–'} />
      <Cell label="To leader" value={l && l.carPosition > 1 ? fmtDelta(l.deltaToLeaderMs / 1000) : '–'} />
      <Cell label="Pits / Pen" value={l ? `${l.numPitStops} / ${l.penalties}s` : '–'} />
    </div>
  );
}

function Cell({ label, value, sub, cls = '', big }: { label: string; value: string; sub?: string; cls?: string; big?: boolean }) {
  return (
    <div className={`tcell ${big ? 'big' : ''}`}>
      <label>{label}</label>
      <span className={`mono ${cls}`}>{value}</span>
      {sub && <small className="muted">{sub}</small>}
    </div>
  );
}
