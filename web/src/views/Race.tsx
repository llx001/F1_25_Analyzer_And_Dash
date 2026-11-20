// Race dash: a few big, high-contrast numbers to read in a glance from a second screen or tablet.
// No charts; everything renders straight from the newest snapshot (at most once per frame).
import { useStore } from '../store';
import { laps } from '../laps';
import { race, type RaceSide } from '../race';
import { fmtDelta, fmtLap, fmtSector, tyreTempColor, wearColor } from '../format';
import { ERS_MAX_J, ERS_MODES, FUEL_MIX, SAFETY_CAR, TYRES, teamColor } from '../../../shared/constants';
import type { CarSummary, CarTelemetry } from '../../../shared/types';

const LEDS = 15;
const ledColor = (i: number) => (i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#a855f7');
const WHEELS = [{ i: 2, label: 'FL' }, { i: 3, label: 'FR' }, { i: 0, label: 'RL' }, { i: 1, label: 'RR' }];
const DELTA_SCALE = 1; // s at full bar
const TOWER_SPAN = 3; // cars shown either side of the player

const label = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-muted';
const card = 'rounded-xl border border-border bg-panel p-3 min-h-0 min-w-0';

export function Race() {
  const snap = useStore((s) => s.snap);
  const meta = useStore((s) => s.liveMeta);
  const t = snap?.player.telemetry, l = snap?.player.lap, st = snap?.player.status, d = snap?.player.damage;
  const sess = snap?.session;
  // totalLaps is only meaningful when it covers the current lap (quali/practice report 1 or a placeholder)
  const total = (sess?.totalLaps ?? 0) >= (snap?.player.lap?.currentLapNum ?? 0) ? sess!.totalLaps : 0;
  const delta = laps.liveDelta();
  const me = snap?.cars.find((c) => c.isPlayer);
  const myLaps = meta?.cars.find((c) => c.isPlayer)?.laps.filter((x) => x.timeMs > 0).slice(-5).reverse() ?? [];
  const best = snap?.player.bestLapTimeMs ?? 0;

  if (!snap || !l) {
    return <main className="grid place-items-center text-muted text-lg">Waiting for the game… get out on track.</main>;
  }

  const gear = t ? (t.gear === -1 ? 'R' : t.gear === 0 ? 'N' : String(t.gear)) : '–';
  const ers = st ? (st.ersStoreEnergy / ERS_MAX_J) * 100 : 0;
  const fuel = st?.fuelRemainingLaps ?? null;
  const s3 = l.sector === 2 && l.sector1Ms && l.sector2Ms ? l.currentLapTimeMs - l.sector1Ms - l.sector2Ms : 0;

  return (
    <main className="flex min-h-0 flex-col gap-2 overflow-auto p-2">
      <RevLights t={t} />
      <Banner flag={st?.vehicleFiaFlags ?? 0} sc={sess?.safetyCarStatus ?? 0} pitLimiter={!!st?.pitLimiterStatus}
        invalid={!!l.currentLapInvalid} paused={!!sess?.gamePaused} />

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-[1fr_1.15fr_1fr]">
        {/* ---- race position and gaps */}
        <section className="grid min-h-0 grid-rows-[auto_1fr_1fr] gap-2">
          <div className={`${card} flex items-end justify-between`}>
            <div>
              <div className={label}>Position</div>
              <div className="font-mono text-[clamp(3.5rem,7vw,6.5rem)] font-bold leading-none">P{l.carPosition}</div>
              <div className="text-sm text-muted">of {snap.cars.length || '–'}{l.gridPosition > 0 && l.gridPosition <= 22 ? ` · started P${l.gridPosition}` : ''}</div>
            </div>
            <div className="text-right">
              <div className={label}>Lap</div>
              <div className="font-mono text-[clamp(2.5rem,4.5vw,4rem)] font-bold leading-none">
                {l.currentLapNum}<span className="text-muted text-[0.5em]">/{total || '–'}</span>
              </div>
              <div className="text-sm text-muted">{total ? `${Math.max(0, total - l.currentLapNum + 1)} to go` : ''}</div>
            </div>
          </div>
          <GapCard title="Ahead" side={race.ahead} ahead />
          <GapCard title="Behind" side={race.behind} ahead={false} />
        </section>

        {/* ---- driving: gear, speed, delta, lap times */}
        <section className={`${card} flex flex-col items-center justify-between gap-2 text-center`}>
          <div className="w-full">
            <div className={label}>Δ {laps.refLabel || 'reference'}</div>
            <div className={`font-mono text-[clamp(3rem,6vw,5.5rem)] font-bold leading-none ${delta == null ? 'text-muted' : delta <= 0 ? 'text-pos' : 'text-neg'}`}>
              {fmtDelta(delta, 2)}
            </div>
            <DeltaBar delta={delta} />
          </div>
          <div className="flex items-end gap-6">
            <div className="font-mono text-[clamp(6rem,14vw,12rem)] font-extrabold leading-[0.85]">{gear}</div>
            <div className="pb-3 text-left">
              <div className="font-mono text-[clamp(2rem,4vw,3.5rem)] font-bold leading-none">{t?.speed ?? 0}</div>
              <div className="text-sm text-muted">km/h</div>
            </div>
          </div>
          <Pedals t={t} />
          <div className="grid w-full grid-cols-3 gap-2 font-mono">
            <Stat k={l.currentLapInvalid ? 'Lap · invalid' : 'Lap'} v={fmtLap(l.currentLapTimeMs)} cls={l.currentLapInvalid ? 'text-neg' : ''} big />
            <Stat k="Last" v={fmtLap(l.lastLapTimeMs)} cls={l.lastLapTimeMs && l.lastLapTimeMs === best ? 'text-best' : ''} big />
            <Stat k="Best" v={fmtLap(best)} cls="text-best" big />
            <Stat k="S1" v={fmtSector(l.sector1Ms)} cls={l.sector === 0 ? 'text-accent' : ''} />
            <Stat k="S2" v={fmtSector(l.sector >= 1 ? l.sector2Ms : 0)} cls={l.sector === 1 ? 'text-accent' : ''} />
            <Stat k="S3" v={fmtSector(s3)} cls={l.sector === 2 ? 'text-accent' : ''} />
          </div>
        </section>

        {/* ---- car: tyres, fuel, ERS */}
        <section className="grid min-h-0 grid-rows-[auto_auto_1fr] gap-2">
          <div className={card}>
            <div className="mb-2 flex items-center gap-2">
              <span className={label}>Tyres</span>
              {st && TYRES[st.visualTyreCompound] && (
                <span className="rounded-full border-2 px-2 font-mono text-sm font-bold"
                  style={{ borderColor: TYRES[st.visualTyreCompound].color, color: TYRES[st.visualTyreCompound].color }}>
                  {TYRES[st.visualTyreCompound].label}
                </span>
              )}
              <span className="text-sm text-muted">{st ? `${st.tyresAgeLaps} laps` : ''}</span>
              <span className="ml-auto text-sm text-muted">pits {l.numPitStops}{l.penalties ? ` · +${l.penalties}s pen` : ''}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {WHEELS.map(({ i, label: w }) => {
                const temp = t?.tyresSurfaceTemperature[i] ?? 0, wear = d?.tyresWear[i] ?? 0;
                return (
                  <div key={w} className="flex items-center gap-3 rounded-lg bg-panel-2 p-2">
                    <div className="h-12 w-7 shrink-0 rounded-md" style={{ background: tyreTempColor(temp) }} />
                    <div className="font-mono leading-tight">
                      <div className="text-2xl font-bold" style={{ color: wearColor(wear) }}>{wear.toFixed(0)}%</div>
                      <div className="text-xs text-muted">{w} · {temp}° · {t?.tyresInnerTemperature[i] ?? 0}° core</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className={card}>
              <div className={label}>Fuel margin</div>
              <div className={`font-mono text-4xl font-bold ${fuel == null ? 'text-muted' : fuel < 0 ? 'text-neg' : fuel < 0.3 ? 'text-amber-400' : 'text-pos'}`}>
                {fuel == null ? '–' : `${fuel >= 0 ? '+' : ''}${fuel.toFixed(2)}`}
              </div>
              <div className="text-sm text-muted">laps · {st ? `${st.fuelInTank.toFixed(1)} kg · ${FUEL_MIX[st.fuelMix] ?? st.fuelMix}` : ''}</div>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between">
                <span className={label}>ERS</span>
                <span className="text-sm text-muted">{st ? ERS_MODES[st.ersDeployMode] : ''}</span>
              </div>
              <div className="font-mono text-4xl font-bold text-amber-400">{ers.toFixed(0)}%</div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-white/5">
                <div className="h-full bg-amber-400" style={{ width: `${ers}%` }} />
              </div>
            </div>
          </div>
          <div className={`${card} grid grid-cols-3 content-start gap-2`}>
            <div>
              <div className={label}>DRS</div>
              <div className={`mt-1 rounded-md px-2 py-1 text-center font-mono text-lg font-bold ${t?.drs ? 'bg-pos text-black' : st?.drsAllowed ? 'border border-pos text-pos' : 'bg-white/5 text-muted'}`}>
                {t?.drs ? 'OPEN' : st?.drsAllowed ? 'AVAIL' : 'OFF'}
              </div>
            </div>
            <Stat k="Brake bias" v={st ? `${st.frontBrakeBias}%` : '–'} big />
            <Stat k="Wing dmg" v={d ? `${Math.max(d.frontLeftWingDamage, d.frontRightWingDamage)}%` : '–'}
              cls={d && Math.max(d.frontLeftWingDamage, d.frontRightWingDamage) > 0 ? 'text-neg' : ''} big />
            <div className="col-span-3">
              <div className={`${label} mb-1`}>Recent laps</div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-sm">
                {myLaps.length === 0 && <span className="text-muted">–</span>}
                {myLaps.map((x) => (
                  <span key={x.lap} className={!x.valid ? 'text-neg line-through' : x.timeMs === best ? 'text-best' : ''}>
                    <span className="text-muted">L{x.lap}</span> {fmtLap(x.timeMs)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      <Tower cars={snap.cars} me={me} />
    </main>
  );
}

function RevLights({ t }: { t?: CarTelemetry | null }) {
  const lit = Math.round(((t?.revLightsPercent ?? 0) / 100) * LEDS);
  return (
    <div className="flex h-4 shrink-0 gap-1">
      {Array.from({ length: LEDS }, (_, i) => (
        <span key={i} className="flex-1 rounded-sm bg-white/5"
          style={i < lit ? { background: ledColor(i), boxShadow: `0 0 12px ${ledColor(i)}` } : undefined} />
      ))}
    </div>
  );
}

/** Flags and car state that need attention. Always takes the same height so the layout doesn't jump. */
function Banner({ flag, sc, pitLimiter, invalid, paused }: { flag: number; sc: number; pitLimiter: boolean; invalid: boolean; paused: boolean }) {
  const items: { text: string; cls: string }[] = [];
  if (sc > 0) items.push({ text: SAFETY_CAR[sc] ?? 'Safety car', cls: 'bg-amber-400 text-black' });
  if (flag === 3) items.push({ text: 'Yellow flag', cls: 'bg-yellow-300 text-black' });
  if (flag === 2) items.push({ text: 'Blue flag', cls: 'bg-blue-500 text-white' });
  if (flag === 4) items.push({ text: 'Red flag', cls: 'bg-red-600 text-white' });
  if (pitLimiter) items.push({ text: 'Pit limiter', cls: 'bg-purple-500 text-white' });
  if (invalid) items.push({ text: 'Lap invalid', cls: 'bg-neg text-white' });
  if (paused) items.push({ text: 'Paused', cls: 'bg-white/10 text-text' });
  return (
    <div className="flex h-9 shrink-0 gap-2">
      {items.length === 0 ? <div className="flex-1 rounded-lg bg-white/[0.02]" /> : items.map((x) => (
        <div key={x.text} className={`flex flex-1 items-center justify-center rounded-lg text-sm font-extrabold uppercase tracking-[0.2em] ${x.cls}`}>
          {x.text}
        </div>
      ))}
    </div>
  );
}

function GapCard({ title, side, ahead }: { title: string; side: RaceSide | null; ahead: boolean }) {
  if (!side) {
    return (
      <div className={`${card} flex flex-col`}>
        <div className={label}>{title}</div>
        <div className="m-auto text-muted">{ahead ? 'Leading' : 'Nobody behind'}</div>
      </div>
    );
  }
  const { car, gapMs, trendMs } = side;
  // Ahead: shrinking gap is good. Behind: growing gap is good.
  const good = trendMs == null ? null : ahead ? trendMs < 0 : trendMs > 0;
  const tyre = TYRES[car.tyre];
  return (
    <div className={`${card} flex flex-col justify-between`}>
      <div className="flex items-center gap-2">
        <span className={label}>{title}</span>
        <span className="h-4 w-1 rounded" style={{ background: teamColor(car.teamId) }} />
        <span className="truncate font-semibold">P{car.position} {car.name}</span>
        {car.pitStatus > 0 && <span className="rounded bg-amber-400 px-1 text-[10px] font-bold text-black">PIT</span>}
        {tyre && <span className="ml-auto font-mono text-sm font-bold" style={{ color: tyre.color }}>{tyre.label}<span className="text-muted font-normal"> {car.tyreAge}L</span></span>}
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className={`font-mono text-[clamp(2.75rem,5vw,4.5rem)] font-bold leading-none ${gapMs < 1000 ? (ahead ? 'text-pos' : 'text-neg') : ''}`}>
          {ahead ? '−' : '+'}{(gapMs / 1000).toFixed(gapMs < 10000 ? 3 : 1)}
        </div>
        <div className="pb-1 text-right font-mono">
          <div className={`text-2xl font-bold ${good == null ? 'text-muted' : good ? 'text-pos' : 'text-neg'}`}>
            {trendMs == null ? '–' : `${trendMs < 0 ? '▼' : '▲'} ${(Math.abs(trendMs) / 1000).toFixed(2)}`}
          </div>
          <div className="text-xs text-muted">per lap · last {fmtLap(car.lastLapTimeMs)}</div>
        </div>
      </div>
      {gapMs > 0 && gapMs < 1000 && (
        <div className={`text-xs font-bold uppercase tracking-widest ${ahead ? 'text-pos' : 'text-neg'}`}>
          {ahead ? 'DRS range' : 'In DRS range of you'}
        </div>
      )}
    </div>
  );
}

function DeltaBar({ delta }: { delta: number | null }) {
  const w = delta == null ? 0 : Math.min(1, Math.abs(delta) / DELTA_SCALE) * 50;
  return (
    <div className="relative mx-auto mt-2 h-2.5 w-full max-w-md rounded bg-white/5">
      <div className="absolute left-1/2 top-[-3px] h-4 w-px bg-white/30" />
      {delta != null && (
        <div className={`absolute top-0 h-full rounded ${delta <= 0 ? 'right-1/2 bg-pos' : 'left-1/2 bg-neg'}`} style={{ width: `${w}%` }} />
      )}
    </div>
  );
}

function Pedals({ t }: { t?: CarTelemetry | null }) {
  const bar = (v: number, color: string) => (
    <div className="h-3 flex-1 overflow-hidden rounded bg-white/5">
      <div className="h-full" style={{ width: `${v * 100}%`, background: color }} />
    </div>
  );
  return (
    <div className="flex w-full max-w-md items-center gap-2 text-[10px] font-semibold text-muted">
      BRK {bar(t?.brake ?? 0, 'var(--neg)')} {bar(t?.throttle ?? 0, 'var(--pos)')} THR
    </div>
  );
}

function Stat({ k, v, cls = '', big }: { k: string; v: string; cls?: string; big?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-panel-2 px-2 py-1.5 text-center">
      <div className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</div>
      <div className={`truncate font-mono font-bold ${big ? 'text-xl' : 'text-base'} ${cls}`}>{v}</div>
    </div>
  );
}

/** Cars around the player with the interval to the car ahead of each. */
function Tower({ cars, me }: { cars: CarSummary[]; me?: CarSummary }) {
  if (!me) return null;
  const near = cars.filter((c) => Math.abs(c.position - me.position) <= TOWER_SPAN);
  return (
    <div className="grid shrink-0 grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-1.5">
      {near.map((c) => {
        const tyre = TYRES[c.tyre];
        return (
          <div key={c.idx} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${c.isPlayer ? 'border-accent bg-accent/15' : 'border-border bg-panel'}`}>
            <span className="font-mono text-lg font-bold">{c.position}</span>
            <span className="h-5 w-1 shrink-0 rounded" style={{ background: teamColor(c.teamId) }} />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-semibold">{c.name}</div>
              <div className="font-mono text-xs text-muted">
                {c.position === 1 ? 'Leader' : `+${(c.deltaToCarInFrontMs / 1000).toFixed(3)}`}
                {c.pitStatus > 0 && <span className="ml-1 font-bold text-amber-400">PIT</span>}
              </div>
            </div>
            {tyre && <span className="font-mono text-sm font-bold" style={{ color: tyre.color }}>{tyre.label}</span>}
          </div>
        );
      })}
    </div>
  );
}
