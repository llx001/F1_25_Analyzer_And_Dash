import { useStore } from '../store';
import { TYRES, teamColor } from '../../../shared/constants';
import { fmtLap } from '../format';

import type { CarSummary } from '../../../shared/types';

const NONE: CarSummary[] = []; // stable ref: zustand selectors must not return a new [] each call

export function Standings() {
  const cars = useStore((s) => s.snap?.cars ?? NONE);
  return (
    <div className="panel standings">
      <div className="panel-title">Standings</div>
      <div className="standings-list">
        {cars.length === 0 && <div className="muted small pad">No cars yet</div>}
        {cars.map((c) => {
          const tyre = TYRES[c.tyre];
          return (
            <div key={c.idx} className={`srow ${c.isPlayer ? 'me' : ''}`}>
              <span className="spos mono">{c.position}</span>
              <span className="steam" style={{ background: teamColor(c.teamId) }} />
              <span className="sname">{c.name}</span>
              {c.pitStatus > 0 && <span className="pit">PIT</span>}
              {tyre && <span className="tyre-badge sm" style={{ borderColor: tyre.color, color: tyre.color }}>{tyre.label}</span>}
              <span className="sgap mono">
                {c.position === 1 ? fmtLap(c.lastLapTimeMs) : `+${(c.deltaToLeaderMs / 1000).toFixed(3)}`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
