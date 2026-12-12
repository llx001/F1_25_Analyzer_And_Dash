// Pace: where the time goes, lap after lap. The lap is cut into corners and the straights between them;
// every stored lap of one driver is timed through each piece and compared with the best pass anyone of
// those laps made there. Shows the ideal lap, a laps × turns heatmap of time lost, sector statistics,
// the biggest opportunities with the reason, and one corner in detail (speed traces of every lap).
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { fetchMeta } from '../api';
import { useSessions } from '../useSessions';
import { explain, meanMetric, usePace, type LapPace, type Pace as PaceData, type SegStat } from '../pace';
import { fillGaps, type CornerMetric } from '../../../shared/corners';
import { SESSION_TYPES, TRACKS, TYRES } from '../../../shared/constants';
import type { CarLaps, SessionMeta } from '../../../shared/types';
import { fmtDelta, fmtLap, fmtSector } from '../format';
import { card, label } from '../ui/style';

const s3 = (ms: number | null | undefined) => (ms == null ? '–' : (ms / 1000).toFixed(3));
const loss = (ms: number) => (ms < 5 ? '' : `+${(ms / 1000).toFixed(ms < 1000 ? 2 : 1).replace(/^0/, '')}`);

/** Cell colour for time lost in a segment: purple = the best pass, then from faint to strong red. */
function heat(ms: number | null, best: boolean): string {
  if (ms == null) return 'transparent';
  if (best) return 'rgba(168,85,247,0.55)';
  const a = Math.min(0.75, 0.06 + (ms / 300) * 0.7);
  return ms < 15 ? 'rgba(34,197,94,0.18)' : `rgba(239,68,68,${a})`;
}

export function Pace() {
  const liveMeta = useStore((s) => s.liveMeta);
  const { list } = useSessions();
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState<SessionMeta | null>(null);
  const uid = picked ?? liveMeta?.uid ?? list?.find((s) => s.laps > 0)?.uid ?? null;
  useEffect(() => {
    if (uid && uid !== liveMeta?.uid) fetchMeta(uid).then(setOther).catch(() => setOther(null));
  }, [uid, liveMeta?.uid]);
  const meta = uid === liveMeta?.uid ? liveMeta : other?.uid === uid ? other : null;

  const cars = meta?.cars.filter((c) => c.laps.some((l) => l.hasTrace)) ?? [];
  const [carIdx, setCarIdx] = useState<number | null>(null);
  const car: CarLaps | undefined = cars.find((c) => c.idx === carIdx) ?? cars.find((c) => c.isPlayer) ?? cars[0];
  const [includeInvalid, setIncludeInvalid] = useState(false);
  const { pace, loading, refLap } = usePace(meta?.uid, meta?.trackId, meta?.trackLength ?? 0, car, includeInvalid);

  const [sel, setSel] = useState<number | null>(null);
  const top = useMemo(() => (pace ? [...pace.stats].sort((a, b) => b.meanLoss - a.meanLoss) : []), [pace]);
  const selected = pace?.stats.find((s) => s.seg.id === sel) ?? top[0];

  return (
    <main className="flex min-h-0 flex-col gap-2 overflow-auto p-2">
      <section className={`${card} flex shrink-0 flex-wrap items-center gap-3`}>
        <select className="select" value={picked ?? ''} onChange={(e) => { setPicked(e.target.value || null); setCarIdx(null); setSel(null); }}>
          <option value="">{liveMeta ? (liveMeta.endedAt ? 'Current session (ended)' : 'Live session') : 'Latest session'}</option>
          {(list ?? []).filter((s) => s.uid !== liveMeta?.uid && s.laps > 0).map((s) => (
            <option key={s.uid} value={s.uid}>
              {s.name || TRACKS[s.trackId] || `Track ${s.trackId}`} · {SESSION_TYPES[s.sessionType] ?? '—'} ·{' '}
              {new Date(s.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} ({s.laps} laps)
            </option>
          ))}
        </select>
        <select className="select" value={car?.idx ?? ''} onChange={(e) => { setCarIdx(Number(e.target.value)); setSel(null); }}>
          {cars.map((c) => <option key={c.idx} value={c.idx}>{c.name}{c.isPlayer ? ' (you)' : ''}</option>)}
        </select>
        <label className="flex items-center gap-1 text-xs text-muted">
          <input type="checkbox" checked={includeInvalid} onChange={(e) => setIncludeInvalid(e.target.checked)} /> count invalid laps
        </label>
        {meta && <span className="text-xs text-muted">{TRACKS[meta.trackId] ?? ''} · {SESSION_TYPES[meta.sessionType] ?? ''}</span>}
        {pace && <Summary pace={pace} car={car} />}
      </section>

      {!meta || !car ? (
        <section className={`${card} text-muted`}>No laps with telemetry yet. Finish a lap and it is analysed here.</section>
      ) : loading && !pace ? (
        <section className={`${card} text-muted`}>Loading {car.laps.filter((l) => l.hasTrace).length} laps…</section>
      ) : !pace ? (
        <section className={`${card} text-muted`}>Not enough data to cut the lap into corners yet.</section>
      ) : (
        <>
          <div className="grid min-h-0 shrink-0 grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <Heatmap pace={pace} sel={selected?.seg.id ?? null} onSel={setSel} />
            <div className="flex min-h-0 flex-col gap-2">
              <Opportunities pace={pace} top={top} onSel={setSel} sel={selected?.seg.id ?? null} />
              <Sectors car={car} includeInvalid={includeInvalid} />
            </div>
          </div>
          {selected && <Detail pace={pace} s={selected} refLap={refLap} />}
        </>
      )}
    </main>
  );
}

// ---------------------------------------------------------------- summary tiles

function Summary({ pace, car }: { pace: PaceData; car?: CarLaps }) {
  const valid = car?.laps.filter((l) => l.valid && l.timeMs > 0) ?? [];
  const best = valid.length ? Math.min(...valid.map((l) => l.timeMs)) : 0;
  const bestS = [0, 1, 2].map((i) => Math.min(...valid.map((l) => [l.s1, l.s2, l.s3][i]).filter((v) => v > 0), Infinity));
  const idealSec = bestS.every(isFinite) ? bestS[0] + bestS[1] + bestS[2] : 0;
  const times = pace.used.map((l) => l.rec.timeMs);
  const mean = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
  const sd = times.length > 1 ? Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / (times.length - 1)) : 0;
  const Tile = ({ k, v, sub, cls = '' }: { k: string; v: string; sub?: string; cls?: string }) => (
    <div className="rounded-lg bg-panel-2 px-3 py-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</div>
      <div className={`font-mono text-lg font-bold leading-tight ${cls}`}>{v}</div>
      {sub && <div className="text-[10px] text-muted">{sub}</div>}
    </div>
  );
  return (
    <div className="ml-auto flex flex-wrap gap-2">
      <Tile k="Best lap" v={fmtLap(best)} cls="text-best" />
      <Tile k="Ideal · turns" v={fmtLap(pace.idealMs)} sub={pace.idealMs && best ? `${fmtDelta((pace.idealMs - best) / 1000)} vs best` : 'best of every segment'} cls="text-pos" />
      <Tile k="Ideal · sectors" v={fmtLap(idealSec)} sub={idealSec && best ? `${fmtDelta((idealSec - best) / 1000)} vs best` : ''} />
      <Tile k="Average" v={fmtLap(mean)} sub={sd ? `σ ${(sd / 1000).toFixed(3)} s · ${times.length} laps` : `${times.length} laps`} />
    </div>
  );
}

// ---------------------------------------------------------------- heatmap

function Heatmap({ pace, sel, onSel }: { pace: PaceData; sel: number | null; onSel: (id: number) => void }) {
  const rows = [...pace.laps].reverse();
  const best = Math.min(...pace.used.map((l) => l.rec.timeMs), Infinity);
  const cols = `3.2rem 5.2rem 3.4rem ${pace.segments.map((s) => (s.corner ? 'minmax(2.1rem,1fr)' : 'minmax(1.5rem,0.7fr)')).join(' ')}`;
  return (
    <section className={`${card} flex min-h-[18rem] flex-col`}>
      <div className={`${label} mb-1`}>
        Turn by turn <span className="font-normal normal-case tracking-normal">· time lost vs the best pass through each corner and straight
          (<span className="text-best">purple</span> = best, red = lost) · click a column for detail</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid min-w-max gap-px font-mono text-[11px]" style={{ gridTemplateColumns: cols }}>
          {/* header */}
          <div className="sticky top-0 z-10 bg-panel py-1 text-[10px] text-muted">Lap</div>
          <div className="sticky top-0 z-10 bg-panel py-1 text-right text-[10px] text-muted">Time</div>
          <div className="sticky top-0 z-10 bg-panel py-1 pr-1 text-right text-[10px] text-muted">Δ</div>
          {pace.segments.map((s) => (
            <button key={s.id} onClick={() => onSel(s.id)} title={`${s.name}: ${Math.round(s.from)}–${Math.round(s.to)} m`}
              className={`sticky top-0 z-10 truncate bg-panel py-1 text-center text-[10px] ${s.corner ? 'font-bold text-text' : 'text-muted'} ${sel === s.id ? 'rounded-t bg-white/10' : ''}`}>
              {s.corner ? s.name : '·'}
            </button>
          ))}
          {/* best row */}
          <div className="py-0.5 text-best">Best</div>
          <div className="py-0.5 text-right text-pos">{fmtLap(pace.idealMs)}</div>
          <div className="py-0.5 pr-1 text-right text-[10px] text-muted">ideal</div>
          {pace.stats.map((s) => (
            <button key={s.seg.id} onClick={() => onSel(s.seg.id)} className={`py-0.5 text-center text-[10px] text-best ${sel === s.seg.id ? 'bg-white/10' : ''}`}
              title={`best ${s3(s.best)} s (L${s.bestLap})`}>{s.best != null ? (s.best / 1000).toFixed(s.best < 10000 ? 2 : 1) : '–'}</button>
          ))}
          {/* average loss row */}
          <div className="border-b border-border py-0.5 text-muted">Avg</div>
          <div className="border-b border-border" />
          <div className="border-b border-border" />
          {pace.stats.map((s) => (
            <button key={s.seg.id} onClick={() => onSel(s.seg.id)}
              className={`border-b border-border py-0.5 text-center text-[10px] font-bold ${s.meanLoss > 80 ? 'text-neg' : s.meanLoss > 30 ? 'text-amber-400' : 'text-muted'} ${sel === s.seg.id ? 'bg-white/10' : ''}`}>
              {loss(s.meanLoss) || '·'}
            </button>
          ))}
          {/* laps */}
          {rows.map((l) => {
            const counted = pace.used.includes(l);
            return [
              <div key={`${l.rec.lap}a`} className={`py-0.5 ${counted ? '' : 'text-muted line-through'}`}>
                L{l.rec.lap}{l.rec.tyreVisual != null && TYRES[l.rec.tyreVisual] && <span className="ml-1 text-[9px]" style={{ color: TYRES[l.rec.tyreVisual].color }}>{TYRES[l.rec.tyreVisual].label}</span>}
              </div>,
              <div key={`${l.rec.lap}b`} className={`py-0.5 text-right ${l.rec.timeMs === best ? 'text-best' : counted ? '' : 'text-muted'}`}>{fmtLap(l.rec.timeMs)}</div>,
              <div key={`${l.rec.lap}c`} className="py-0.5 pr-1 text-right text-[10px] text-muted">{counted && best < Infinity && l.rec.timeMs !== best ? `+${((l.rec.timeMs - best) / 1000).toFixed(2)}` : ''}</div>,
              ...pace.stats.map((s, k) => {
                const v = l.seg[k];
                const d = v != null && s.best != null ? v - s.best : null;
                const isBest = counted && s.bestLap === l.rec.lap;
                return (
                  <button key={`${l.rec.lap}-${k}`} onClick={() => onSel(s.seg.id)}
                    title={v != null ? `L${l.rec.lap} ${s.seg.name}: ${s3(v)} s${d != null ? ` (${fmtDelta(d / 1000)})` : ''}` : 'no data'}
                    className={`rounded-sm py-0.5 text-center text-[10px] ${counted ? '' : 'opacity-40'} ${sel === s.seg.id ? 'outline outline-1 outline-white/40' : ''}`}
                    style={{ background: heat(d, isBest) }}>
                    {d == null ? '' : isBest ? '★' : loss(d)}
                  </button>
                );
              }),
            ];
          })}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- opportunities

function Opportunities({ pace, top, onSel, sel }: { pace: PaceData; top: SegStat[]; onSel: (id: number) => void; sel: number | null }) {
  const total = pace.stats.reduce((a, s) => a + s.meanLoss, 0);
  const list = top.filter((s) => s.meanLoss >= 10).slice(0, 6);
  const max = Math.max(1, ...list.map((s) => s.meanLoss));
  return (
    <section className={`${card} flex flex-col`}>
      <div className={`${label} mb-1`}>Biggest opportunities <span className="font-normal normal-case tracking-normal">· average lap vs your best pass, and why</span></div>
      {pace.used.length < 2 ? <div className="text-sm text-muted">Needs at least two laps.</div> : (
        <>
          <div className="mb-2 text-xs text-muted">
            An average lap leaves <span className="font-mono font-bold text-neg">{s3(total)} s</span> against the best of every segment.
          </div>
          <ul className="flex flex-col gap-1.5">
            {list.map((s) => {
              const k = s.seg.corner ? pace.corners.indexOf(s.seg.corner) : -1;
              const best = k >= 0 ? pace.laps.find((l) => l.rec.lap === s.bestLap)?.corners?.[k] : undefined;
              const avg = k >= 0 ? meanMetric(pace.used.map((l) => l.corners?.[k]).filter((m): m is CornerMetric => !!m)) : undefined;
              const why = k >= 0 ? explain(avg, best) : straightWhy(pace, s);
              return (
                <li key={s.seg.id}>
                  <button onClick={() => onSel(s.seg.id)} className={`grid w-full grid-cols-[3.6rem_3.6rem_1fr] items-center gap-2 rounded px-1 text-left text-xs ${sel === s.seg.id ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                    <span className="font-semibold">{s.seg.name}</span>
                    <span className="font-mono text-neg">+{s3(s.meanLoss)}</span>
                    <span className="min-w-0">
                      <span className="relative block h-1 rounded bg-white/5">
                        <span className="absolute left-0 top-0 h-1 rounded bg-neg" style={{ width: `${(s.meanLoss / max) * 100}%` }} />
                      </span>
                      <span className="block truncate text-[11px] text-muted">{why ? `on average ${why} than L${s.bestLap}` : `best on L${s.bestLap}`}</span>
                    </span>
                  </button>
                </li>
              );
            })}
            {!list.length && <li className="text-xs text-muted">Every segment within 0.01 s of your best on average. Very consistent.</li>}
          </ul>
        </>
      )}
    </section>
  );
}

/** Straights: the time is made by the exit of the corner before, so compare the entry speed. */
function straightWhy(pace: PaceData, s: SegStat): string {
  const v = (l: LapPace | undefined) => {
    if (!l) return null;
    const sp = fillGaps(l.trace.ch.speed, l.trace.n);
    return sp ? sp[Math.min(l.trace.n - 1, Math.round(s.seg.from / l.trace.binM))] : null;
  };
  const best = v(pace.laps.find((l) => l.rec.lap === s.bestLap));
  const avgs = pace.used.map(v).filter((x): x is number => x != null);
  if (best == null || !avgs.length) return '';
  const d = avgs.reduce((a, b) => a + b, 0) / avgs.length - best;
  return Math.abs(d) >= 3 ? `onto the straight ${d > 0 ? '+' : '−'}${Math.round(Math.abs(d))} km/h` : '';
}

// ---------------------------------------------------------------- sectors

function Sectors({ car, includeInvalid }: { car: CarLaps; includeInvalid: boolean }) {
  const done = car.laps.filter((l) => l.timeMs > 0 && l.s1 > 0 && l.s2 > 0 && l.s3 > 0);
  const used = done.filter((l) => includeInvalid || l.valid);
  const col = (i: number) => used.map((l) => [l.s1, l.s2, l.s3][i]);
  const st = [0, 1, 2].map((i) => {
    const v = col(i);
    if (!v.length) return null;
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1)) : 0;
    const best = Math.min(...v);
    return { best, mean, sd, last: v.at(-1)!, bestLap: used[v.indexOf(best)].lap };
  });
  return (
    <section className={`${card} flex flex-col`}>
      <div className={`${label} mb-1`}>Sector by sector</div>
      {!used.length ? <div className="text-sm text-muted">Sector times appear once a lap is finished.</div> : (
        <table className="w-full font-mono text-xs tabular-nums [&_td]:py-1 [&_th]:py-1">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr className="border-b border-border"><th className="text-left">&nbsp;</th><th className="text-right">Best</th><th className="text-right">Avg</th><th className="text-right">σ</th><th className="text-right">Last</th><th className="text-right">Avg loss</th></tr>
          </thead>
          <tbody>
            {st.map((s, i) => s && (
              <tr key={i} className="border-b border-white/5">
                <td className="font-sans font-semibold">S{i + 1}</td>
                <td className="text-right text-best" title={`L${s.bestLap}`}>{fmtSector(s.best)}</td>
                <td className="text-right">{fmtSector(s.mean)}</td>
                <td className={`text-right ${s.sd > 300 ? 'text-amber-400' : 'text-muted'}`}>{(s.sd / 1000).toFixed(3)}</td>
                <td className={`text-right ${s.last <= s.best ? 'text-best' : s.last - s.best < 100 ? 'text-pos' : ''}`}>{fmtSector(s.last)}</td>
                <td className={`text-right ${s.mean - s.best > 200 ? 'text-neg' : ''}`}>+{s3(s.mean - s.best)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- one segment in detail

const W = 1000, H = 220, HP = 70;

function Detail({ pace, s, refLap }: { pace: PaceData; s: SegStat; refLap: number | null }) {
  const seg = s.seg, c = seg.corner;
  const k = c ? pace.corners.indexOf(c) : -1;
  const len = pace.segments.at(-1)?.to ?? 0;
  const lo = Math.max(0, seg.from - 60), hi = Math.min(len, seg.to + 60);
  const shown = pace.laps.filter((l) => pace.used.includes(l));
  const bestLap = shown.find((l) => l.rec.lap === s.bestLap);
  const last = shown.at(-1);

  const series = useMemo(() => shown.map((l) => {
    const tr = l.trace, b0 = Math.floor(lo / tr.binM), b1 = Math.min(tr.n - 1, Math.ceil(hi / tr.binM));
    const pts = (ch: (number | null)[]) => {
      const out: [number, number][] = [];
      for (let i = b0; i <= b1; i++) { const v = ch[i]; if (v != null) out.push([i * tr.binM, v]); }
      return out;
    };
    return { lap: l.rec.lap, speed: pts(tr.ch.speed), thr: pts(tr.ch.throttle), brk: pts(tr.ch.brake) };
  }), [shown, lo, hi]);
  const all = series.flatMap((x) => x.speed.map((p) => p[1]));
  const vMin = Math.max(0, Math.min(...all, 400) - 10), vMax = Math.max(...all, 0) + 10;
  const X = (d: number) => ((d - lo) / (hi - lo || 1)) * W;
  const Y = (v: number) => H - ((v - vMin) / (vMax - vMin || 1)) * H;
  const P = (v: number) => HP - (v / 100) * HP;
  const line = (pts: [number, number][], y: (v: number) => number) => pts.map(([d, v], i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const style = (lap: number) => lap === s.bestLap ? { stroke: 'var(--best)', w: 2.5, o: 1 } : lap === last?.rec.lap ? { stroke: '#fff', w: 1.8, o: 0.9 } : { stroke: '#94a3b8', w: 1, o: 0.28 };
  const order = [...series].sort((a, b) => Number(a.lap === s.bestLap) * 2 + Number(a.lap === last?.rec.lap) - (Number(b.lap === s.bestLap) * 2 + Number(b.lap === last?.rec.lap)));

  const bestM = k >= 0 ? bestLap?.corners?.[k] : undefined;
  const avgM = k >= 0 ? meanMetric(shown.map((l) => l.corners?.[k]).filter((m): m is CornerMetric => !!m)) : undefined;
  const cs = k >= 0 ? pace.cornerStats[k] : undefined;

  return (
    <section className={`${card} grid shrink-0 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]`}>
      <div className="min-w-0">
        <div className="mb-1 flex flex-wrap items-baseline gap-x-3">
          <span className="text-2xl font-bold">{seg.name}</span>
          <span className="text-xs text-muted">{c ? (c.flat ? 'flat-out corner' : 'corner') : 'straight'} · {Math.round(seg.from)}–{Math.round(seg.to)} m</span>
          <span className="text-xs"><span className="text-best">━ best L{s.bestLap}</span> · <span className="text-text">━ last L{last?.rec.lap}</span> · <span className="text-muted">━ other laps</span></span>
          {refLap != null && <span className="ml-auto text-[10px] text-muted">corners: track database, or detected on L{refLap}</span>}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-56 w-full">
          <rect x={X(seg.from)} y={0} width={X(seg.to) - X(seg.from)} height={H} fill="rgba(255,255,255,0.03)" />
          {c && <line x1={X(c.apex)} x2={X(c.apex)} y1={0} y2={H} stroke="rgba(255,255,255,0.25)" strokeDasharray="4 4" />}
          {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="rgba(255,255,255,0.05)" />)}
          {order.map((x) => { const st = style(x.lap); return <path key={x.lap} d={line(x.speed, Y)} fill="none" stroke={st.stroke} strokeWidth={st.w} strokeOpacity={st.o} vectorEffect="non-scaling-stroke" />; })}
          <text x={4} y={12} fill="#6b7280" fontSize="11">{Math.round(vMax)} km/h</text>
          <text x={4} y={H - 4} fill="#6b7280" fontSize="11">{Math.round(vMin)}</text>
        </svg>
        <svg viewBox={`0 0 ${W} ${HP}`} preserveAspectRatio="none" className="mt-1 h-14 w-full">
          <rect x={X(seg.from)} y={0} width={X(seg.to) - X(seg.from)} height={HP} fill="rgba(255,255,255,0.03)" />
          {order.filter((x) => x.lap === s.bestLap || x.lap === last?.rec.lap).map((x) => {
            const dash = x.lap === s.bestLap ? undefined : '5 3';
            return [
              <path key={`${x.lap}t`} d={line(x.thr, P)} fill="none" stroke="var(--pos)" strokeWidth={1.5} strokeDasharray={dash} vectorEffect="non-scaling-stroke" />,
              <path key={`${x.lap}b`} d={line(x.brk, P)} fill="none" stroke="var(--neg)" strokeWidth={1.5} strokeDasharray={dash} vectorEffect="non-scaling-stroke" />,
            ];
          })}
          <text x={4} y={11} fill="#6b7280" fontSize="10">throttle / brake · solid = best, dashed = last</text>
        </svg>
        {k >= 0 && bestM && avgM && (
          <div className="mt-2 text-sm">
            <span className="text-muted">Your average here vs your best pass: </span>
            <span className="font-semibold">{explain(avgM, bestM) || 'same driving, the difference is small'}</span>
            <span className="text-muted"> · costs </span><span className="font-mono text-neg">+{s3(s.meanLoss)} s</span><span className="text-muted"> a lap</span>
          </div>
        )}
      </div>

      <div className="min-h-0 min-w-0 overflow-auto">
        {cs && (
          <div className="mb-2 grid grid-cols-4 gap-1.5 text-center">
            <Mini k="Brake" v={cs.brakeToApex ? `${Math.round(cs.brakeToApex.mean)} m` : '–'} sub={cs.brakeToApex && cs.brakeToApex.n > 1 ? `±${cs.brakeToApex.sd.toFixed(0)} before apex` : 'before apex'} warn={(cs.brakeToApex?.sd ?? 0) > 10} />
            <Mini k="Apex" v={cs.minSpeed ? `${Math.round(cs.minSpeed.mean)}` : '–'} sub={cs.minSpeed && cs.minSpeed.n > 1 ? `±${cs.minSpeed.sd.toFixed(1)} km/h` : 'km/h'} warn={(cs.minSpeed?.sd ?? 0) > 4} />
            <Mini k="Exit" v={cs.exitSpeed ? `${Math.round(cs.exitSpeed.mean)}` : '–'} sub={cs.exitSpeed && cs.exitSpeed.n > 1 ? `±${cs.exitSpeed.sd.toFixed(1)} km/h` : 'km/h'} warn={(cs.exitSpeed?.sd ?? 0) > 5} />
            <Mini k="Pickup" v={cs.pickup ? `${Math.round(cs.pickup.mean)} m` : '–'} sub={cs.pickup && cs.pickup.n > 1 ? `±${cs.pickup.sd.toFixed(0)} after apex` : 'after apex'} warn={(cs.pickup?.sd ?? 0) > 15} />
          </div>
        )}
        <table className="w-full font-mono text-xs tabular-nums [&_td]:py-0.5 [&_th]:py-1">
          <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wide text-muted">
            <tr className="border-b border-border">
              <th className="text-left">Lap</th><th className="text-right">Time</th><th className="text-right">Lost</th>
              {k >= 0 ? <><th className="text-right">Brake m</th><th className="text-right">Apex</th><th className="text-right">Exit</th><th className="text-right">Pickup</th></>
                : <><th className="text-right">Entry</th><th className="text-right">Top</th></>}
            </tr>
          </thead>
          <tbody>
            {[...pace.laps].reverse().map((l) => {
              const v = l.seg[seg.id], d = v != null && s.best != null ? v - s.best : null;
              const m = k >= 0 ? l.corners?.[k] : undefined;
              const counted = pace.used.includes(l);
              const isBest = counted && l.rec.lap === s.bestLap;
              return (
                <tr key={l.rec.lap} className={`border-b border-white/5 ${counted ? '' : 'opacity-40'} ${isBest ? 'text-best' : ''}`}>
                  <td>L{l.rec.lap}{!l.rec.valid && <span className="ml-1 text-[9px] text-neg">inv</span>}</td>
                  <td className="text-right">{s3(v)}</td>
                  <td className={`text-right ${d == null || isBest ? '' : d > 80 ? 'text-neg' : d > 30 ? 'text-amber-400' : 'text-muted'}`}>{isBest ? '★' : d == null ? '' : `+${s3(d)}`}</td>
                  {k >= 0 ? (
                    <>
                      <td className="text-right">{m?.brakeToApex != null ? Math.round(m.brakeToApex) : '–'}</td>
                      <td className="text-right">{m ? Math.round(m.minSpeed) : '–'}</td>
                      <td className="text-right">{m ? Math.round(m.exitSpeed) : '–'}</td>
                      <td className="text-right">{m?.throttlePickup != null ? Math.round(m.throttlePickup) : '–'}</td>
                    </>
                  ) : <StraightCells l={l} from={seg.from} to={seg.to} />}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StraightCells({ l, from, to }: { l: LapPace; from: number; to: number }) {
  const tr = l.trace, sp = tr.ch.speed;
  const b0 = Math.round(from / tr.binM), b1 = Math.min(tr.n - 1, Math.round(to / tr.binM));
  let top = 0, entry: number | null = null;
  for (let i = b0; i <= b1; i++) { const v = sp[i]; if (v == null) continue; if (entry == null) entry = v; if (v > top) top = v; }
  return <><td className="text-right">{entry != null ? Math.round(entry) : '–'}</td><td className="text-right">{top ? Math.round(top) : '–'}</td></>;
}

function Mini({ k, v, sub, warn }: { k: string; v: string; sub: string; warn?: boolean }) {
  return (
    <div className="rounded-lg bg-panel-2 px-1.5 py-1">
      <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</div>
      <div className="font-mono text-base font-bold">{v}</div>
      <div className={`text-[10px] ${warn ? 'text-amber-400' : 'text-muted'}`} title={warn ? 'Varies a lot from lap to lap' : undefined}>{sub}</div>
    </div>
  );
}
