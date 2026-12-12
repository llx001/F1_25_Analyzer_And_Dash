// Race dash: big, high-contrast numbers to read in a glance from a second screen or tablet.
// Shows what the game's own HUD doesn't: gaps and their trend, the delta to a reference lap with live
// sectors, the next corner with the reference braking point, where this lap gains or loses time (map and
// corner strip), tyre/fuel/damage detail. No speed, gear or rev lights: the game shows those.
// Everything renders straight from the newest snapshot (at most once per frame).
import { useStore } from '../store';
import { laps } from '../laps';
import { race, type RaceSide } from '../race';
import { deltaTrend } from '../trial';
import { brakeTempColor, fmtDelta, fmtLap, fmtSector, tyreTempColor, wearColor } from '../format';
import { ERS_MAX_J, ERS_MODES, FUEL_MIX, SAFETY_CAR, TYRES, teamColor } from '../../../shared/constants';
import type { CarDamage, CarSummary, LapData, SessionMeta } from '../../../shared/types';
import { card, deltaCls, label } from '../ui/style';
import { Stat } from '../ui/Stat';
import { DeltaBar } from '../ui/DeltaBar';
import { Trend } from '../ui/Trend';
import { RefSelector } from '../components/RefSelector';
import { CornerStrip, NextCorner } from '../components/Coach';
import { DeltaMap } from '../components/DeltaMap';
import { targetOf, useTargetCfg } from '../target';

const WHEELS = [{ i: 2, label: 'FL' }, { i: 3, label: 'FR' }, { i: 0, label: 'RL' }, { i: 1, label: 'RR' }];
const DELTA_SCALE = 1; // s at full bar
const TOWER_SPAN = 3; // cars shown either side of the player

/** Lap time of the reference lap: its last recorded time bin. */
function refLapMs(): number | null {
  if (laps.refFull?.timeMs) return laps.refFull.timeMs;
  const t = laps.ref.time;
  for (let i = t.length - 1; i >= Math.max(0, t.length - 30); i--) if (t[i] != null) return t[i]!;
  return null;
}

export function Race() {
  const snap = useStore((s) => s.snap);
  const meta = useStore((s) => s.liveMeta);
  const t = snap?.player.telemetry, l = snap?.player.lap, st = snap?.player.status, d = snap?.player.damage;
  const sess = snap?.session;
  // totalLaps is only meaningful when it covers the current lap (quali/practice report 1 or a placeholder)
  const total = (sess?.totalLaps ?? 0) >= (snap?.player.lap?.currentLapNum ?? 0) ? (sess?.totalLaps ?? 0) : 0;
  const delta = laps.liveDelta();
  const me = snap?.cars.find((c) => c.isPlayer);
  const best = snap?.player.bestLapTimeMs ?? 0;
  const cfg = useTargetCfg();

  if (!snap || !l) {
    return <main className="grid place-items-center text-muted text-lg">Waiting for the game… get out on track.</main>;
  }

  const ers = st ? (st.ersStoreEnergy / ERS_MAX_J) * 100 : 0;
  const fuel = st?.fuelRemainingLaps ?? null;
  const refMs = refLapMs();
  const predicted = delta != null && refMs ? refMs + delta * 1000 : 0;
  const target = targetOf(meta?.cars.find((c) => c.isPlayer)?.laps ?? [], cfg);
  const lastVsTarget = target && l.lastLapTimeMs > 0 ? (l.lastLapTimeMs - target.ms) / 1000 : null;

  return (
    <main className="flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden p-2">
      <Banner flag={st?.vehicleFiaFlags ?? 0} sc={sess?.safetyCarStatus ?? 0} pitLimiter={!!st?.pitLimiterStatus}
        invalid={!!l.currentLapInvalid} paused={!!sess?.gamePaused} />

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* ---- race position and gaps */}
        <section className="flex min-h-0 flex-col gap-2">
          <div className={`${card} flex items-end justify-between`}>
            <div>
              <div className={label}>Position</div>
              <div className="font-mono text-[clamp(3.5rem,min(7vw,11vh),7.5rem)] font-bold leading-none">P{l.carPosition}</div>
              <div className="text-sm text-muted">of {snap.cars.length || '–'}{l.gridPosition > 0 && l.gridPosition <= 22 ? ` · started P${l.gridPosition}` : ''}</div>
            </div>
            <div className="text-right">
              <div className={label}>Lap</div>
              <div className="font-mono text-[clamp(2.5rem,min(5vw,8vh),5rem)] font-bold leading-none">
                {l.currentLapNum}<span className="text-muted text-[0.5em]">/{total || '–'}</span>
              </div>
              <div className="text-sm text-muted">{total ? `${Math.max(0, total - l.currentLapNum + 1)} to go` : ''}
                {l.numPitStops ? ` · ${l.numPitStops} stop${l.numPitStops > 1 ? 's' : ''}` : ''}
                {l.penalties ? <span className="text-neg"> · +{l.penalties}s</span> : null}</div>
            </div>
          </div>
          <GapCard title="Ahead" side={race.ahead} ahead />
          <GapCard title="Behind" side={race.behind} ahead={false} />
        </section>

        {/* ---- pace: delta, live sectors, next corner */}
        <section className="flex min-h-0 flex-col gap-2">
          <div className={`${card} flex flex-1 flex-col justify-center text-center`}>
            <div className="flex items-center justify-center gap-2">
              <span className={label}>Δ vs</span>
              <RefSelector storageKey="raceRefMode" fallback="target" />
            </div>
            <div className={`font-mono text-[clamp(3rem,min(7.5vw,15vh),11rem)] font-bold leading-none ${deltaCls(delta)}`}>
              {fmtDelta(delta, 2)}
            </div>
            <DeltaBar delta={delta} scale={DELTA_SCALE} size="lg" />
            <Trend trend={deltaTrend()} />
            <div className="mt-2 grid grid-cols-5 gap-2 font-mono">
              <Stat k={l.currentLapInvalid ? 'Lap · invalid' : `Lap ${l.currentLapNum}`} v={fmtLap(l.currentLapTimeMs)} cls={l.currentLapInvalid ? 'text-neg' : ''} big />
              <Stat k="Predicted" v={predicted ? fmtLap(predicted) : '–'} cls={predicted && best && predicted < best ? 'text-best' : deltaCls(delta)} big />
              <Stat k={lastVsTarget != null ? `Last ${fmtDelta(lastVsTarget, 2)}` : 'Last'} v={fmtLap(l.lastLapTimeMs)}
                cls={l.lastLapTimeMs && l.lastLapTimeMs === best ? 'text-best' : lastVsTarget == null ? '' : lastVsTarget <= 0.2 ? 'text-pos' : lastVsTarget > 0.6 ? 'text-neg' : 'text-amber-300'} big />
              <Stat k={target ? `Target · ${target.n ? `avg ${target.n}` : 'set'}` : 'Target'} v={target ? fmtLap(target.ms) : '–'} big />
              <Stat k="Best" v={fmtLap(best)} cls="text-best" big />
            </div>
          </div>
          <LiveSectors l={l} meta={meta} delta={delta} />
          <NextCorner dist={l.lapDistance} big />
        </section>

        {/* ---- track and car */}
        <section className="flex min-h-0 flex-col gap-2">
          <div className={`${card} relative flex min-h-[14rem] flex-1 flex-col !p-1 !pt-7`}>
            <div className={`${label} absolute left-3 top-2`}>This lap <span className="font-normal normal-case tracking-normal">· <span className="text-pos">gain</span> / <span className="text-neg">loss</span> · <span className="text-best">○ reference</span></span></div>
            <DeltaMap />
          </div>
          <div className={card}>
            <div className="mb-1.5 flex items-center gap-2">
              <span className={label}>Tyres</span>
              {st && TYRES[st.visualTyreCompound] && (
                <span className="rounded-full border-2 px-2 font-mono text-xs font-bold"
                  style={{ borderColor: TYRES[st.visualTyreCompound].color, color: TYRES[st.visualTyreCompound].color }}>
                  {TYRES[st.visualTyreCompound].label}
                </span>
              )}
              <span className="text-sm text-muted">{st ? `${st.tyresAgeLaps} laps old` : ''}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {WHEELS.map(({ i, label: w }) => {
                const temp = t?.tyresSurfaceTemperature[i] ?? 0, core = t?.tyresInnerTemperature[i] ?? 0;
                const wear = d?.tyresWear[i] ?? 0, brake = t?.brakesTemperature[i] ?? 0;
                return (
                  <div key={w} className="flex items-stretch gap-2 rounded-lg bg-panel-2 p-1.5">
                    <div className="w-2.5 shrink-0 rounded" style={{ background: tyreTempColor(temp) }} />
                    <div className="min-w-0 flex-1 font-mono leading-tight">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-[clamp(1.4rem,3.5vh,2.25rem)] font-bold leading-none" style={{ color: wearColor(wear) }}>{wear.toFixed(0)}<span className="text-[0.55em]">%</span></span>
                        <span className="text-xs font-bold text-muted">{w}</span>
                      </div>
                      <div className="truncate text-xs">
                        <span style={{ color: tyreTempColor(temp) }}>{temp}°</span><span className="text-muted">/{core}°</span>
                        <span className="text-muted"> · {t ? t.tyresPressure[i].toFixed(1) : '–'}psi · </span>
                        <span style={{ color: brakeTempColor(brake) }}>B{brake}°</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className={card}>
              <div className={label}>Fuel margin</div>
              <div className={`font-mono text-[clamp(1.75rem,4.5vh,2.75rem)] font-bold leading-tight ${fuel == null ? 'text-muted' : fuel < 0 ? 'text-neg' : fuel < 0.3 ? 'text-amber-400' : 'text-pos'}`}>
                {fuel == null ? '–' : `${fuel >= 0 ? '+' : ''}${fuel.toFixed(2)}`}
              </div>
              <div className="truncate text-xs text-muted">laps · {st ? `${st.fuelInTank.toFixed(1)} kg · ${FUEL_MIX[st.fuelMix] ?? st.fuelMix}` : ''}</div>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between">
                <span className={label}>ERS</span>
                <span className="text-xs text-muted">{st ? ERS_MODES[st.ersDeployMode] : ''}</span>
              </div>
              <div className="font-mono text-[clamp(1.75rem,4.5vh,2.75rem)] font-bold leading-tight text-amber-400">{ers.toFixed(0)}%</div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-white/5">
                <div className="h-full bg-amber-400" style={{ width: `${ers}%` }} />
              </div>
            </div>
          </div>
          <div className={`${card} grid grid-cols-3 gap-2`}>
            <div className="min-w-0 rounded-lg bg-panel-2 px-2 py-1.5 text-center">
              <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">DRS</div>
              <div className={`mt-0.5 rounded px-1 font-mono text-lg font-bold ${t?.drs ? 'bg-pos text-black' : st?.drsAllowed ? 'text-pos' : 'text-muted'}`}>
                {t?.drs ? 'OPEN' : st?.drsAllowed ? 'AVAIL' : 'OFF'}
              </div>
            </div>
            <Stat k="Brake bias" v={st ? `${st.frontBrakeBias}%` : '–'} big />
            <Stat k="Engine" v={t ? `${t.engineTemperature}°` : '–'} big />
            <Damage d={d} />
          </div>
        </section>
      </div>

      <CornerStrip dist={l.lapDistance} big />
      <Tower cars={snap.cars} me={me} />
    </main>
  );
}

/**
 * Sectors of the lap in progress, coloured like timing screens: purple = fastest of anyone this session,
 * green = your personal best, yellow = slower. The running sector shows its own live delta.
 */
function LiveSectors({ l, meta, delta }: { l: LapData; meta: SessionMeta | null; delta: number | null }) {
  const me = meta?.cars.find((c) => c.isPlayer);
  const bestOf = (laps: { s1: number; s2: number; s3: number; valid: boolean }[], i: number) =>
    Math.min(...laps.filter((r) => r.valid).map((r) => [r.s1, r.s2, r.s3][i]).filter((v) => v > 0), Infinity);
  const pb = [0, 1, 2].map((i) => bestOf(me?.laps ?? [], i));
  const overall = [0, 1, 2].map((i) => Math.min(...(meta?.cars ?? []).map((c) => bestOf(c.laps, i))));
  const ideal = pb.every(isFinite) ? pb[0] + pb[1] + pb[2] : 0;
  const done = [l.sector >= 1 ? l.sector1Ms : 0, l.sector >= 2 ? l.sector2Ms : 0, 0];
  const running = l.sector === 0 ? l.currentLapTimeMs : l.sector === 1 ? l.currentLapTimeMs - l.sector1Ms : l.currentLapTimeMs - l.sector1Ms - l.sector2Ms;
  const runDelta = delta != null && race.sectorStartDelta != null ? delta - race.sectorStartDelta : null;

  return (
    <div className={`${card} grid grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-2`}>
      {[0, 1, 2].map((i) => {
        const v = done[i], live = i === l.sector;
        const color = !v ? '' : l.currentLapInvalid ? 'text-muted' : v <= overall[i] ? 'text-best' : v <= pb[i] ? 'text-pos' : 'text-amber-300';
        const bg = !v || l.currentLapInvalid ? 'bg-panel-2' : v <= overall[i] ? 'bg-best/15' : v <= pb[i] ? 'bg-pos/15' : 'bg-amber-300/10';
        return (
          <div key={i} className={`rounded-lg px-2 py-1.5 text-center ${live ? 'bg-white/[0.07] ring-1 ring-white/30' : bg}`}>
            <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">S{i + 1}{isFinite(pb[i]) ? ` · pb ${fmtSector(pb[i])}` : ''}</div>
            <div className={`font-mono text-[clamp(1.25rem,3.4vh,2rem)] font-bold leading-tight ${live ? 'text-text/70' : color}`}>
              {v ? fmtSector(v) : live ? fmtSector(running) : '––.–––'}
            </div>
            <div className={`font-mono text-xs ${live ? deltaCls(runDelta) : v && isFinite(pb[i]) ? deltaCls(v - pb[i]) : 'text-muted'}`}>
              {live ? (runDelta != null ? `${fmtDelta(runDelta, 2)} so far` : '\u00a0')
                : v && isFinite(pb[i]) ? `${fmtDelta((v - pb[i]) / 1000)} pb` : '\u00a0'}
            </div>
          </div>
        );
      })}
      <div className="flex flex-col justify-center rounded-lg bg-panel-2 px-2 py-1.5 text-center" title="Sum of your best valid sectors">
        <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Ideal</div>
        <div className="font-mono text-base font-bold text-best">{ideal ? fmtLap(ideal) : '–'}</div>
      </div>
    </div>
  );
}

/** Damaged parts only; a single line when the car is clean. */
function Damage({ d }: { d?: CarDamage | null }) {
  if (!d) return null;
  const parts: [string, number][] = [
    ['FW L', d.frontLeftWingDamage], ['FW R', d.frontRightWingDamage], ['Rear wing', d.rearWingDamage],
    ['Floor', d.floorDamage], ['Diffuser', d.diffuserDamage], ['Sidepod', d.sidepodDamage],
    ['Gearbox', d.gearBoxDamage], ['Engine', d.engineDamage],
  ];
  const hit = parts.filter(([, v]) => v > 0);
  const faults = [d.drsFault ? 'DRS fault' : '', d.ersFault ? 'ERS fault' : ''].filter(Boolean);
  return (
    <div className="col-span-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
      <span className={label}>Damage</span>
      {hit.length === 0 && faults.length === 0 && <span className="text-pos">None</span>}
      {hit.map(([k, v]) => <span key={k}><span className="text-muted">{k}</span> <b style={{ color: wearColor(v) }}>{v}%</b></span>)}
      {faults.map((f) => <b key={f} className="text-neg">{f}</b>)}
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
      <div className={`${card} flex flex-1 flex-col`}>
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
    <div className={`${card} flex flex-1 flex-col justify-between`}>
      <div className="flex items-center gap-2">
        <span className={label}>{title}</span>
        <span className="h-4 w-1 rounded" style={{ background: teamColor(car.teamId) }} />
        <span className="truncate font-semibold">P{car.position} {car.name}</span>
        {car.pitStatus > 0 && <span className="rounded bg-amber-400 px-1 text-[10px] font-bold text-black">PIT</span>}
        {tyre && <span className="ml-auto font-mono text-sm font-bold" style={{ color: tyre.color }}>{tyre.label}<span className="text-muted font-normal"> {car.tyreAge}L</span></span>}
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className={`font-mono text-[clamp(2.75rem,min(6vw,11vh),6.5rem)] font-bold leading-none ${gapMs < 1000 ? (ahead ? 'text-pos' : 'text-neg') : ''}`}>
          {ahead ? '−' : '+'}{(gapMs / 1000).toFixed(gapMs < 10000 ? 3 : 1)}
        </div>
        <div className="pb-1 text-right font-mono">
          <div className={`text-[clamp(1.5rem,4vh,2.25rem)] font-bold ${good == null ? 'text-muted' : good ? 'text-pos' : 'text-neg'}`}>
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

/** Cars around the player with the interval to the car ahead of each. */
function Tower({ cars, me }: { cars: CarSummary[]; me?: CarSummary }) {
  if (!me) return null;
  const near = cars.filter((c) => Math.abs(c.position - me.position) <= TOWER_SPAN);
  return (
    <div className="grid shrink-0 grid-cols-2 gap-1.5 sm:grid-cols-4 lg:auto-cols-[minmax(0,1fr)] lg:grid-flow-col lg:grid-cols-none">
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
