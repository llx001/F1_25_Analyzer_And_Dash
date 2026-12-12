// Compare two drivers (or two laps of one driver): lap time table + chart, overlaid traces,
// and synchronized playback on a mini-sector dominance map.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { exportUrls, fetchMeta, fetchTrace } from '../api';
import { useSessions } from '../useSessions';
import { bestLapOf, buildIndex, carOf, defaultLap, timeAtDist } from '../trace';
import { seek, setDuration } from '../playback';
import { fmtDelta, fmtLap } from '../format';
import { SESSION_TYPES, TRACKS, teamColor } from '../../../shared/constants';
import type { CarLaps, LapTrace, SessionMeta } from '../../../shared/types';
import { LapTable } from '../components/compare/LapTable';
import { LapChart } from '../components/compare/LapChart';
import { CompareTraces } from '../components/compare/CompareTraces';
import { CompareMap } from '../components/compare/CompareMap';
import { Readouts } from '../components/compare/Readouts';
import { PlaybackBar } from '../components/compare/PlaybackBar';
import { A_COLOR, B_COLOR } from '../components/compare/colors';
import { CornerTable } from '../components/compare/CornerTable';
import { Consistency } from '../components/compare/Consistency';
import { cornerMetrics, cornersFor, type Corner } from '../../../shared/corners';
import { useTrack } from '../useTrack';


type Tab = 'laps' | 'corners' | 'consistency';
const TABS: [Tab, string][] = [['laps', 'Laps'], ['corners', 'Corners'], ['consistency', 'Consistency']];

interface Sel { a: number | null; b: number | null; lapA: number | null; lapB: number | null; }

const hasTracedLap = (c: CarLaps | undefined, lap: number | null) =>
  lap != null && !!c?.laps.some((l) => l.lap === lap && l.hasTrace);

export function Compare() {
  const liveMeta = useStore((s) => s.liveMeta);
  const compareUid = useStore((s) => s.compareUid);
  const { list, refresh } = useSessions();
  const sessions = list ?? [];
  const [otherMeta, setOtherMeta] = useState<SessionMeta | null>(null);
  const setUid = (u: string | null) => useStore.setState({ compareUid: u });
  const picked = compareUid === liveMeta?.uid ? null : compareUid; // null = follow the current session
  // No current session (game in menus): fall back to the most recent stored one.
  const uid = picked ?? (liveMeta ? null : sessions.find((s) => s.laps > 0)?.uid ?? null);
  const meta = uid == null || uid === liveMeta?.uid ? liveMeta : otherMeta?.uid === uid ? otherMeta : null;

  // The picked session was deleted (here or on another screen): go back to the current one.
  useEffect(() => { if (list && picked && !list.some((s) => s.uid === picked)) setUid(null); }, [list, picked]);
  useEffect(() => {
    if (uid && uid !== liveMeta?.uid) fetchMeta(uid).then(setOtherMeta).catch(() => setOtherMeta(null));
  }, [uid, liveMeta?.uid]);

  // ---- selection, with sensible defaults as laps come in
  const [sel, setSel] = useState<Sel>({ a: null, b: null, lapA: null, lapB: null });
  const selUid = useRef<string | null>(null);
  useEffect(() => {
    if (!meta) return;
    const sessionChanged = selUid.current !== meta.uid;
    selUid.current = meta.uid;
    setSel((prev) => {
      const s = sessionChanged ? { a: null, b: null, lapA: null, lapB: null } : prev;
      const exists = (i: number | null) => i != null && meta.cars.some((c) => c.idx === i);
      const withLaps = meta.cars.filter((c) => c.laps.length);
      const a = exists(s.a) ? s.a : (withLaps.find((c) => c.isPlayer) ?? withLaps[0])?.idx ?? null;
      const b = exists(s.b) ? s.b : (withLaps.find((c) => c.idx !== a) ?? withLaps[0])?.idx ?? null;
      const ca = carOf(meta, a), cb = carOf(meta, b);
      const lapA = hasTracedLap(ca, s.lapA) && a === s.a ? s.lapA : defaultLap(ca);
      let lapB = hasTracedLap(cb, s.lapB) && b === s.b ? s.lapB : defaultLap(cb);
      // Same driver on both sides: default B to a different lap than A
      if (a === b && lapB === lapA && !(s.b === b && s.lapB === lapB)) {
        lapB = cb?.laps.filter((l) => l.hasTrace && l.lap !== lapA).at(-1)?.lap ?? lapB;
      }
      const next = { a, b, lapA, lapB };
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [meta]);

  // A lap picked in the session browser: side A shows it, side B the same driver's best other lap.
  const focus = useStore((s) => s.compareFocus);
  useEffect(() => {
    if (!focus || !meta || meta.uid !== focus.uid) return;
    const c = carOf(meta, focus.car);
    if (hasTracedLap(c, focus.lap)) {
      const best = defaultLap(c);
      const other = best != null && best !== focus.lap ? best : c?.laps.filter((l) => l.hasTrace && l.lap !== focus.lap).at(-1)?.lap ?? focus.lap;
      setSel({ a: focus.car, lapA: focus.lap, b: focus.car, lapB: other });
    }
    useStore.setState({ compareFocus: null });
  }, [focus, meta]);

  // ---- traces
  const [trA, setTrA] = useState<LapTrace | null>(null);
  const [trB, setTrB] = useState<LapTrace | null>(null);
  useEffect(() => load(meta?.uid, sel.a, sel.lapA, setTrA), [meta?.uid, sel.a, sel.lapA]);
  useEffect(() => load(meta?.uid, sel.b, sel.lapB, setTrB), [meta?.uid, sel.b, sel.lapB]);
  const ixA = useMemo(() => (trA ? buildIndex(trA) : null), [trA]);
  const ixB = useMemo(() => (trB ? buildIndex(trB) : null), [trB]);
  useEffect(() => { setDuration(Math.max(ixA?.duration ?? 0, ixB?.duration ?? 0)); seek(0); }, [ixA, ixB]);

  const ca = carOf(meta, sel.a), cb = carOf(meta, sel.b);

  // ---- corners: detected once on the faster of the two loaded laps, so both share the same zones
  const ref = !trA ? trB : !trB ? trA : trB.timeMs > 0 && trB.timeMs < trA.timeMs ? trB : trA;
  // ... unless the track database has stored corners, which are used as they are.
  const track = useTrack(meta?.trackId);
  const trackId = meta?.trackId;
  const corners = useMemo(() => (ref && trackId != null ? cornersFor(trackId, ref) : []), [ref, trackId, track]);
  const mA = useMemo(() => (trA && corners.length ? cornerMetrics(trA, corners) : null), [trA, corners]);
  const mB = useMemo(() => (trB && corners.length ? cornerMetrics(trB, corners) : null), [trB, corners]);
  const refLabel = ref ? `${carOf(meta, ref.car)?.name ?? `Car ${ref.car + 1}`} L${ref.lap}` : '–';
  const seekCorner = (c: Corner) => { const ix = ixA ?? ixB; if (ix) seek(timeAtDist(ix, c.entry)); };
  const [tab, setTab] = useState<Tab>('laps');

  const carsWithLaps = meta?.cars.filter((c) => c.laps.length) ?? [];

  return (
    <div className="compare">
      <div className="panel cmp-head">
        <select className="select" value={picked ?? ''} onChange={(e) => setUid(e.target.value || null)}
          onFocus={refresh}>
          <option value="">{!liveMeta ? 'Latest session' : liveMeta.endedAt ? 'Current session (ended)' : 'Live session'}</option>
          {sessions.filter((s) => s.uid !== liveMeta?.uid).map((s) => (
            <option key={s.uid} value={s.uid}>
              {TRACKS[s.trackId] ?? `Track ${s.trackId}`} · {SESSION_TYPES[s.sessionType] ?? '—'} ·{' '}
              {new Date(s.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} ({s.laps} laps)
            </option>
          ))}
        </select>
        <CarSelect label="A" color={A_COLOR} cars={carsWithLaps} value={sel.a}
          onChange={(a) => setSel((s) => ({ ...s, a, lapA: defaultLap(carOf(meta, a)) }))} />
        <span className="muted">vs</span>
        <CarSelect label="B" color={B_COLOR} cars={carsWithLaps} value={sel.b}
          onChange={(b) => setSel((s) => ({ ...s, b, lapB: defaultLap(carOf(meta, b)) }))} />
        <Summary a={ca} b={cb} />
        {meta && <ExportMenu uid={meta.uid} a={sel.a != null && hasTracedLap(ca, sel.lapA) ? { car: sel.a, lap: sel.lapA! } : null}
          b={sel.b != null && hasTracedLap(cb, sel.lapB) ? { car: sel.b, lap: sel.lapB! } : null}
          refLap={ref ? { car: ref.car, lap: ref.lap } : null} />}
      </div>

      {!meta || !carsWithLaps.length ? (
        <div className="panel cmp-empty muted">
          No laps recorded yet. Complete a lap and it shows up here. Every car's laps are stored, so you can
          compare against AI drivers or ghosts too.
        </div>
      ) : (
        <>
          <div className="cmp-left">
            <div className="flex gap-1">
              {TABS.map(([id, label]) => (
                <button key={id} className={`btn sm ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
                  {label}{id === 'corners' && corners.length ? ` · ${corners.length}` : ''}
                </button>
              ))}
            </div>
            {tab === 'laps' && <>
              <LapTable a={ca} b={cb} lapA={sel.lapA} lapB={sel.lapB}
                onPickA={(lapA) => setSel((s) => ({ ...s, lapA }))}
                onPickB={(lapB) => setSel((s) => ({ ...s, lapB }))} />
              <LapChart key={`${meta.uid}-${sel.a}-${sel.b}-${meta.updatedAt}`} a={ca} b={cb} />
            </>}
            {tab === 'corners' && (
              <CornerTable corners={corners} mA={mA} mB={mB} refLabel={refLabel} onPick={seekCorner}
                lapDeltaMs={trA?.timeMs && trB?.timeMs ? trB.timeMs - trA.timeMs : null} />
            )}
            {tab === 'consistency' && <Consistency uid={meta.uid} a={ca} b={cb} corners={corners} refLabel={refLabel} />}
          </div>
          <div className="cmp-right">
            <div className="cmp-top">
              <CompareMap trA={trA} trB={trB} ixA={ixA} ixB={ixB} corners={corners} />
              <Readouts trA={trA} trB={trB} ixA={ixA} ixB={ixB}
                nameA={ca ? `${ca.name} L${sel.lapA ?? '–'}` : 'A'} nameB={cb ? `${cb.name} L${sel.lapB ?? '–'}` : 'B'} />
            </div>
            <CompareTraces trA={trA} trB={trB} ixA={ixA} ixB={ixB} corners={corners} />
            <PlaybackBar />
          </div>
        </>
      )}
    </div>
  );
}

function load(uid: string | undefined, car: number | null, lap: number | null, set: (t: LapTrace | null) => void) {
  set(null);
  if (!uid || car == null || lap == null) return;
  let cancelled = false;
  fetchTrace(uid, car, lap).then((t) => { if (!cancelled) set(t); }).catch(() => {});
  return () => { cancelled = true; };
}

function CarSelect({ label, color, cars, value, onChange }: {
  label: string; color: string; cars: CarLaps[]; value: number | null; onChange: (idx: number) => void;
}) {
  const c = cars.find((x) => x.idx === value);
  return (
    <label className="car-select" style={{ borderColor: color }}>
      <span className="car-select-tag" style={{ background: color }}>{label}</span>
      <span className="steam" style={{ background: teamColor(c?.teamId ?? 255) }} />
      <select className="select bare" value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
        {cars.map((x) => (
          <option key={x.idx} value={x.idx}>{x.name}{x.isPlayer ? ' (you)' : ''} · {x.laps.length} laps</option>
        ))}
      </select>
    </label>
  );
}

function Summary({ a, b }: { a?: CarLaps; b?: CarLaps }) {
  const stats = (c?: CarLaps) => {
    const valid = c?.laps.filter((l) => l.valid && l.timeMs > 0) ?? [];
    const avg = valid.length ? valid.reduce((s, l) => s + l.timeMs, 0) / valid.length : 0;
    return { best: bestLapOf(c)?.timeMs ?? 0, avg, valid: valid.length };
  };
  const sa = stats(a), sb = stats(b);
  const gap = sa.best && sb.best ? (sb.best - sa.best) / 1000 : null;
  return (
    <div className="cmp-summary mono">
      <div><label>Best A</label><span style={{ color: A_COLOR }}>{fmtLap(sa.best)}</span></div>
      <div><label>Best B</label><span style={{ color: B_COLOR }}>{fmtLap(sb.best)}</span></div>
      <div><label>Gap B–A</label><span className={gap == null ? '' : gap > 0 ? 'neg' : 'pos'}>{fmtDelta(gap)}</span></div>
      <div><label>Avg A / B</label><span>{fmtLap(sa.avg)} / {fmtLap(sb.avg)}</span></div>
      <div><label>Valid laps</label><span>{sa.valid} / {sb.valid}</span></div>
    </div>
  );
}

type LapRef = { car: number; lap: number } | null;

/** Download links for the selected laps and the whole session. */
function ExportMenu({ uid, a, b, refLap }: { uid: string; a: LapRef; b: LapRef; refLap: LapRef }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // Close on a click/tap outside the menu or Escape (not on mouse leave: the gap below the button would close it).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const item = (href: string, label: string) => (
    <a key={href} href={href} download onClick={() => setOpen(false)}
      className="block whitespace-nowrap rounded px-2 py-1 text-text no-underline hover:bg-white/5">
      {label}
    </a>
  );
  return (
    <div className="relative" ref={root}>
      <button className={`btn sm ${open ? 'active' : ''}`} onClick={() => setOpen((o) => !o)}>Export ▾</button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 min-w-52 rounded-lg border border-border bg-panel-2 p-1 text-xs shadow-xl">
          {a && [item(exportUrls.traceCsv(uid, a.car, a.lap), `Lap A trace · CSV`), item(exportUrls.traceJson(uid, a.car, a.lap), `Lap A trace · JSON`)]}
          {b && [item(exportUrls.traceCsv(uid, b.car, b.lap), `Lap B trace · CSV`), item(exportUrls.traceJson(uid, b.car, b.lap), `Lap B trace · JSON`)]}
          <div className="my-1 border-t border-border" />
          {item(exportUrls.lapsCsv(uid), 'All lap times · CSV')}
          {item(exportUrls.cornersCsv(uid, refLap ?? undefined), 'Corner metrics, all laps · CSV')}
        </div>
      )}
    </div>
  );
}
