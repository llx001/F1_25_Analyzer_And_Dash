import { useStore } from '../store';
import { TYRES } from '../../../shared/constants';
import { brakeTempColor, tyreTempColor, wearColor } from '../format';

// Game wheel order: 0 RL, 1 RR, 2 FL, 3 FR
const LAYOUT = [
  { i: 2, label: 'FL' }, { i: 3, label: 'FR' },
  { i: 0, label: 'RL' }, { i: 1, label: 'RR' },
];

export function Tyres() {
  const t = useStore((s) => s.snap?.player.telemetry);
  const d = useStore((s) => s.snap?.player.damage);
  const st = useStore((s) => s.snap?.player.status);
  const compound = st ? TYRES[st.visualTyreCompound] : undefined;

  return (
    <div className="panel tyres">
      <div className="panel-title">
        Tyres
        {compound && (
          <span className="tyre-badge" style={{ borderColor: compound.color, color: compound.color }}>{compound.label}</span>
        )}
        {st && <span className="muted small">{st.tyresAgeLaps} laps</span>}
      </div>
      <div className="tyre-grid">
        {LAYOUT.map(({ i, label }) => {
          const surf = t?.tyresSurfaceTemperature[i] ?? 0;
          const inner = t?.tyresInnerTemperature[i] ?? 0;
          const wear = d?.tyresWear[i] ?? 0;
          const brake = t?.brakesTemperature[i] ?? 0;
          return (
            <div key={label} className="tyre">
              <div className="tyre-body" style={{ background: tyreTempColor(surf) }}>
                <div className="tyre-core" style={{ background: tyreTempColor(inner) }} />
                <div className="tyre-wear" style={{ height: `${Math.min(100, wear)}%` }} />
              </div>
              <div className="tyre-data mono">
                <div className="tyre-label">{label}</div>
                <div><b>{surf}°</b> <span className="muted">surf</span></div>
                <div>{inner}° <span className="muted">core</span></div>
                <div style={{ color: wearColor(wear) }}>{wear.toFixed(1)}% <span className="muted">wear</span></div>
                <div>{(t?.tyresPressure[i] ?? 0).toFixed(1)} <span className="muted">psi</span></div>
                <div style={{ color: brakeTempColor(brake) }}>{brake}° <span className="muted">brake</span></div>
              </div>
            </div>
          );
        })}
      </div>
      {d && (
        <div className="damage mono small">
          <span>FW L {d.frontLeftWingDamage}%</span>
          <span>FW R {d.frontRightWingDamage}%</span>
          <span>RW {d.rearWingDamage}%</span>
          <span>Floor {d.floorDamage}%</span>
          <span>GB {d.gearBoxDamage}%</span>
          <span>Eng {d.engineDamage}%</span>
        </div>
      )}
    </div>
  );
}
