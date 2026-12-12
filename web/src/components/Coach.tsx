// Live corner coaching shared by the Trial and Race views: the next corner with the reference braking
// point, and the corners of the lap in progress coloured by time gained or lost against the reference.
import { laps } from '../laps';
import { trial, why, type CornerResult } from '../trial';
import { fmtDelta } from '../format';
import { card, label } from '../ui/style';

const cls = (d: number | null | undefined) => (d == null ? '' : d <= 0 ? 'text-pos' : 'text-neg');

// ---------------------------------------------------------------- next corner

export function NextCorner({ dist, big }: { dist: number; big?: boolean }) {
  const len = laps.trackLength;
  const up = len ? trial.upcoming(dist, len) : null;
  const k = up?.corner.id ?? -1;
  const ref = trial.refMetrics?.[k];
  const last = trial.lastLap?.results[k];
  // distance to the reference braking point, counting the wrap to the next lap
  const brakeDist = up && ref?.brakePoint != null ? up.toEntry + (ref.brakePoint - up.corner.entry) : null;
  const braking = !!up && brakeDist != null && brakeDist <= 0 && !up.inside;

  return (
    <section className={`${card} flex flex-col ${big ? 'justify-center' : ''}`}>
      <div className={label}>Next corner</div>
      {!up || !ref ? (
        <div className="mt-3 text-sm text-muted">Corners are detected on the reference lap. Pick or finish a lap with a stored trace.</div>
      ) : (
        <>
          <div className="mt-1 flex items-baseline gap-3">
            <span className={`font-mono font-bold leading-none ${big ? 'text-[clamp(3rem,min(6vw,9vh),6rem)]' : 'text-5xl'}`}>{up.corner.name}</span>
            <span className={`font-mono text-muted ${big ? 'text-2xl' : 'text-lg'}`}>{up.inside ? 'in the corner' : `${Math.max(0, Math.round(up.toEntry))} m`}</span>
          </div>
          {ref.brakePoint != null && !up.inside ? (
            <div className={`mt-2 rounded-lg px-3 py-2 text-center font-mono font-bold ${big ? 'text-[clamp(1.5rem,4vh,2.5rem)]' : 'text-2xl'} ${braking ? 'bg-neg text-white' : 'bg-white/5'}`}>
              {braking ? 'BRAKE' : `brake in ${Math.max(0, Math.round(brakeDist!))} m`}
            </div>
          ) : (
            <div className={`mt-2 rounded-lg bg-white/5 px-3 py-2 text-center font-mono text-muted ${big ? 'text-[clamp(1.1rem,3vh,1.75rem)]' : 'text-lg'}`}>
              {up.corner.flat ? 'flat out' : up.inside ? 'apex → pick up the throttle' : 'no braking'}
            </div>
          )}
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Stat k="Reference brake" v={ref.brakeToApex != null ? `${Math.round(ref.brakeToApex)} m` : '–'} sub="before apex" />
            <Stat k="Min speed" v={`${Math.round(ref.minSpeed)}`} sub="km/h" />
            <Stat k="Pickup" v={ref.throttlePickup != null && ref.throttlePickup > 0 ? `${Math.round(ref.throttlePickup)} m` : '–'} sub="after min speed" />
          </dl>
          {last && (
            <div className={`mt-3 border-t border-border pt-2 ${big ? 'text-base' : 'text-xs'}`}>
              <span className="text-muted">Last lap here: </span>
              <span className={`font-mono ${cls(last.dTimeMs)}`}>{fmtDelta(last.dTimeMs / 1000)}</span>
              <span className="text-muted"> {why(last)}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wide text-muted">{k}</dt>
      <dd className="font-mono text-xl font-semibold leading-tight">{v}</dd>
      <div className="text-[10px] text-muted">{sub}</div>
    </div>
  );
}

// ---------------------------------------------------------------- live corner strip

/** Fill colour for a corner delta: red = lost time, green = gained, stronger with size. */
function tint(ms: number): string {
  const a = Math.min(0.6, Math.abs(ms) / 250);
  return ms > 0 ? `rgba(239,68,68,${a})` : `rgba(34,197,94,${a})`;
}

export function CornerStrip({ dist, big }: { dist: number; big?: boolean }) {
  const corners = trial.corners;
  if (!corners.length) return null;
  const up = trial.upcoming(dist, laps.trackLength);
  const byId = new Map<number, CornerResult>(trial.live.map((r) => [r.corner.id, r]));
  const prev = new Map<number, CornerResult>((trial.lastLap?.results ?? []).map((r) => [r.corner.id, r]));
  const lastRes = trial.live.at(-1);

  return (
    <section className={`${card} shrink-0`}>
      <div className="mb-1 flex items-baseline justify-between">
        <div className={label}>This lap, corner by corner <span className="font-normal normal-case tracking-normal">· gained (green) or lost (red) vs reference · faded = last lap</span></div>
        {lastRes && (
          <div className={big ? 'text-base' : 'text-xs'}>
            <span className="font-semibold">{lastRes.corner.name}</span>{' '}
            <span className={`font-mono ${cls(lastRes.dTimeMs)}`}>{fmtDelta(lastRes.dTimeMs / 1000)}</span>{' '}
            <span className="text-muted">{why(lastRes)}</span>
          </div>
        )}
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${corners.length}, minmax(0, 1fr))` }}>
        {corners.map((c) => {
          const r = byId.get(c.id), p = prev.get(c.id);
          const next = up?.corner.id === c.id;
          const shown = r ?? p;
          return (
            <div key={c.id} title={shown ? `${c.name}${r ? '' : ' (last lap)'}: ${why(shown) || 'same as reference'}` : c.name}
              className={`rounded px-1 text-center ${big ? 'py-2' : 'py-1.5'} ${next ? 'ring-2 ring-white/70' : ''}`}
              style={{ background: r ? tint(r.dTimeMs) : 'rgba(255,255,255,0.04)' }}>
              <div className={`font-semibold text-text/80 ${big ? 'text-xs' : 'text-[10px]'}`}>{c.name}</div>
              <div className={`font-mono ${big ? 'text-[clamp(0.8rem,2.2vh,1.2rem)] font-bold' : 'text-[11px]'} ${r ? '' : p ? (p.dTimeMs > 0 ? 'text-neg/50' : 'text-pos/50') : 'text-muted'}`}>
                {shown ? `${shown.dTimeMs >= 0 ? '+' : '−'}${(Math.abs(shown.dTimeMs) / 1000).toFixed(2)}` : '·'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

