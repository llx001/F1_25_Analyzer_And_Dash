import { useStore } from '../store';
import { ERS_MAX_J, ERS_MODES, FUEL_MIX } from '../../../shared/constants';

const LEDS = 15;
const ledColor = (i: number) => (i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#a855f7');

export function Cluster() {
  const t = useStore((s) => s.snap?.player.telemetry);
  const st = useStore((s) => s.snap?.player.status);
  const m = useStore((s) => s.snap?.player.motion);

  const lit = Math.round(((t?.revLightsPercent ?? 0) / 100) * LEDS);
  const gear = t ? (t.gear === -1 ? 'R' : t.gear === 0 ? 'N' : String(t.gear)) : '–';
  const ers = st ? (st.ersStoreEnergy / ERS_MAX_J) * 100 : 0;
  const rpmPct = t && st?.maxRPM ? Math.min(100, (t.engineRPM / st.maxRPM) * 100) : 0;

  return (
    <div className="panel cluster">
      <div className="revlights">
        {Array.from({ length: LEDS }, (_, i) => (
          <span key={i} className="led" style={i < lit ? { background: ledColor(i), boxShadow: `0 0 10px ${ledColor(i)}` } : undefined} />
        ))}
      </div>

      <div className="cluster-main">
        <div className="pedal-bar" title="Brake">
          <div className="pedal-fill brake" style={{ height: `${(t?.brake ?? 0) * 100}%` }} />
          <span>BRK</span>
        </div>
        <div className="cluster-center">
          <div className="gear mono">{gear}</div>
          <div className="speed mono">{t?.speed ?? 0}<small> km/h</small></div>
          <div className="rpm-bar"><div style={{ width: `${rpmPct}%` }} /></div>
          <div className="rpm mono">{t?.engineRPM ?? 0} rpm</div>
        </div>
        <div className="pedal-bar" title="Throttle">
          <div className="pedal-fill throttle" style={{ height: `${(t?.throttle ?? 0) * 100}%` }} />
          <span>THR</span>
        </div>
      </div>

      <div className="steer-bar">
        <div className="steer-ind" style={{ left: `${50 + (t?.steer ?? 0) * 50}%` }} />
      </div>

      <div className="cluster-stats">
        <div className="stat">
          <label>DRS</label>
          <span className={`badge ${t?.drs ? 'on' : st?.drsAllowed ? 'avail' : ''}`}>
            {t?.drs ? 'OPEN' : st?.drsAllowed ? 'AVAIL' : 'OFF'}
          </span>
        </div>
        <div className="stat wide">
          <label>ERS {st ? ERS_MODES[st.ersDeployMode] : ''}</label>
          <div className="meter"><div style={{ width: `${ers}%`, background: '#eab308' }} /></div>
          <span className="mono small">{ers.toFixed(0)}%</span>
        </div>
        <div className="stat">
          <label>Fuel</label>
          <span className="mono">{st ? st.fuelInTank.toFixed(1) : '–'}<small>kg</small></span>
          <span className={`mono small ${st && st.fuelRemainingLaps < 0 ? 'neg' : 'pos'}`}>
            {st ? `${st.fuelRemainingLaps >= 0 ? '+' : ''}${st.fuelRemainingLaps.toFixed(2)} laps` : ''}
          </span>
        </div>
        <div className="stat">
          <label>Mix</label>
          <span className="mono">{st ? FUEL_MIX[st.fuelMix] ?? st.fuelMix : '–'}</span>
        </div>
        <div className="stat">
          <label>Brake bias</label>
          <span className="mono">{st?.frontBrakeBias ?? '–'}%</span>
        </div>
        <div className="stat">
          <label>Engine</label>
          <span className="mono">{t?.engineTemperature ?? '–'}°</span>
        </div>
        <div className="stat gforce">
          <label>G</label>
          <GForce lat={m?.gLat ?? 0} long={m?.gLong ?? 0} />
        </div>
      </div>
    </div>
  );
}

function GForce({ lat, long }: { lat: number; long: number }) {
  const R = 30, MAX = 5;
  const cx = Math.max(-1, Math.min(1, lat / MAX)) * R;
  const cy = Math.max(-1, Math.min(1, -long / MAX)) * R;
  return (
    <svg viewBox="-34 -34 68 68" className="gforce-svg">
      <circle r={R} className="g-ring" />
      <circle r={R * 0.6} className="g-ring" />
      <circle r={R * 0.2} className="g-ring" />
      <line x1={-R} x2={R} y1={0} y2={0} className="g-ring" />
      <line y1={-R} y2={R} x1={0} x2={0} className="g-ring" />
      <circle cx={cx} cy={cy} r={4} className="g-dot" />
    </svg>
  );
}
