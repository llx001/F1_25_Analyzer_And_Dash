// Session browser: filter and group the stored sessions, rename/annotate one, review and delete its laps,
// open a lap in Compare, export, import and delete. Deleting asks for a second click instead of a dialog.
import { useEffect, useMemo, useRef, useState } from 'react';
import { closeSession, deleteLap, deleteSessions, exportUrls, fetchMeta, importSession, patchSession } from '../api';
import { openInCompare, useStore } from '../store';
import { useSessions } from '../useSessions';
import { fmtDuration, fmtLap, fmtSector, wearColor } from '../format';
import { SESSION_TYPES, TRACKS, TYRES, WEATHER } from '../../../shared/constants';
import { ConfirmButton } from '../components/ConfirmButton';
import { card, label } from '../ui/style';
import type { SessionFilter, SessionListItem, SessionMeta } from '../../../shared/types';

const trackName = (id: number) => TRACKS[id] ?? `Track ${id}`;
const typeName = (t: number) => SESSION_TYPES[t] ?? '—';
const title = (s: Pick<SessionListItem, 'name' | 'trackId' | 'sessionType'>) => s.name || `${trackName(s.trackId)} · ${typeName(s.sessionType)}`;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const TRACK_OPTIONS = Object.entries(TRACKS).map(([id, name]) => [Number(id), name] as const).sort((a, b) => a[1].localeCompare(b[1]));
const TYPE_OPTIONS = Object.entries(SESSION_TYPES).filter(([id]) => Number(id) > 0).map(([id, name]) => [Number(id), name] as const);

function dayLabel(t: number) {
  const d = new Date(t), today = new Date();
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

interface Filters { track: string; type: string; from: string; to: string; q: string }
const NO_FILTERS: Filters = { track: '', type: '', from: '', to: '', q: '' };

function toQuery(f: Filters): SessionFilter {
  return {
    track: f.track ? Number(f.track) : undefined,
    type: f.type ? Number(f.type) : undefined,
    from: f.from ? new Date(`${f.from}T00:00:00`).getTime() : undefined,
    to: f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : undefined,
    q: f.q.trim() || undefined,
  };
}

export function Sessions() {
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [q, setQ] = useState(''); // the search box, applied after a pause
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.q === q ? x : { ...x, q })), 250); return () => clearTimeout(t); }, [q]);
  const query = useMemo(() => toQuery(f), [f]);
  const filtered = Object.values(query).some((v) => v !== undefined);

  const { list, error, refresh, setList } = useSessions(query);
  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  // The open session must exist in the list; otherwise show the first one.
  useEffect(() => {
    if (!list) return;
    if (!open || !list.some((s) => s.uid === open)) setOpen(list.find((s) => s.live)?.uid ?? list[0]?.uid ?? null);
    setSelected((s) => {
      const keep = new Set([...s].filter((u) => list.some((x) => x.uid === u)));
      return keep.size === s.size ? s : keep;
    });
  }, [list, open]);

  const run = async (fn: () => Promise<unknown>) => {
    setMsg('');
    try { await fn(); } catch (e) { setMsg((e as Error).message); }
    refresh();
  };

  const remove = (uids: string[]) => run(async () => {
    const failed = await deleteSessions(uids);
    const cmp = useStore.getState().compareUid;
    if (cmp && uids.includes(cmp)) useStore.setState({ compareUid: null });
    setList((l) => l && l.filter((x) => !uids.includes(x.uid) || failed.includes(x.uid)));
    setSelected(new Set());
    if (failed.length) throw new Error(`${failed.length} of ${uids.length} sessions could not be deleted`);
  });

  const doImport = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    run(async () => { setOpen(await importSession(file)); });
    if (fileInput.current) fileInput.current.value = '';
  };

  const toggle = (uid: string) => setSelected((s) => {
    const n = new Set(s);
    if (!n.delete(uid)) n.add(uid);
    return n;
  });

  const ended = list?.filter((s) => !s.live) ?? [];
  const groups = useMemo(() => {
    const out: { label: string; items: SessionListItem[] }[] = [];
    const live = (list ?? []).filter((s) => s.live);
    if (live.length) out.push({ label: 'Recording now', items: live });
    for (const s of (list ?? []).filter((x) => !x.live).sort((a, b) => b.startedAt - a.startedAt)) {
      const l = dayLabel(s.startedAt);
      const g = out.at(-1);
      if (g && g.label === l) g.items.push(s); else out.push({ label: l, items: [s] });
    }
    return out;
  }, [list]);
  const item = list?.find((s) => s.uid === open) ?? null;

  return (
    <main className="grid min-h-0 gap-2 p-2 lg:grid-cols-[minmax(320px,440px)_minmax(0,1fr)]">
      {/* ---------------- list */}
      <section className={`${card} flex flex-col gap-2 !p-0`}>
        <div className="flex shrink-0 flex-col gap-2 border-b border-border p-2">
          <div className="flex items-center gap-2">
            <input className="select min-w-0 flex-1" placeholder="Search name, notes, tags, track" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn sm" onClick={() => fileInput.current?.click()} title="Add a session from an export.json file">Import</button>
            <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => doImport(e.target.files)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="select" value={f.track} onChange={(e) => setF({ ...f, track: e.target.value })}>
              <option value="">All tracks</option>
              {TRACK_OPTIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              <option value="">All types</option>
              {TYPE_OPTIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <input type="date" className="select" value={f.from} max={f.to || undefined} title="From" onChange={(e) => setF({ ...f, from: e.target.value })} />
            <input type="date" className="select" value={f.to} min={f.from || undefined} title="To" onChange={(e) => setF({ ...f, to: e.target.value })} />
            {filtered && <button className="btn sm" onClick={() => { setF(NO_FILTERS); setQ(''); }}>Clear</button>}
          </div>
          <div className="flex min-h-6 items-center gap-2">
            <span className="text-xs text-muted">{list ? `${list.length} session${list.length === 1 ? '' : 's'}${filtered ? ' match' : ''}` : ''}</span>
            <span className="ml-auto flex items-center gap-2">
              {msg && <span className="text-neg">{msg}</span>}
              {selected.size > 0 ? (
                <ConfirmButton label={`Delete selected (${selected.size})`} confirm={`Delete ${selected.size} for good?`} onConfirm={() => remove([...selected])} />
              ) : ended.length > 0 && (
                <button className="btn sm" onClick={() => setSelected(new Set(ended.map((s) => s.uid)))}>Select all ended</button>
              )}
            </span>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto pb-2">
          {error && !list ? <div className="p-3 text-neg">Could not load sessions: {error}</div>
            : !list ? <div className="p-3 text-muted">Loading…</div>
            : !list.length ? (
              <div className="p-3 text-muted">
                {filtered ? 'No session matches these filters.' : 'No stored sessions yet. Complete a lap and the session shows up here.'}
              </div>
            ) : groups.map((g) => (
              <div key={g.label}>
                <div className={`${label} sticky top-0 z-[1] bg-panel px-3 py-1.5`}>{g.label}</div>
                {g.items.map((s) => (
                  <div key={s.uid} onClick={() => setOpen(s.uid)}
                    className={`flex cursor-pointer items-center gap-2 border-l-2 px-3 py-2 hover:bg-white/[0.03] ${s.uid === open ? 'border-accent bg-white/[0.05]' : 'border-transparent'}`}>
                    <input type="checkbox" checked={selected.has(s.uid)} disabled={s.live} title={s.live ? 'End the session before deleting it' : 'Select'}
                      onClick={(e) => e.stopPropagation()} onChange={() => toggle(s.uid)} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{title(s)}</div>
                      <div className="truncate text-xs text-muted">
                        {s.name ? `${trackName(s.trackId)} · ${typeName(s.sessionType)} · ` : ''}{clock(s.startedAt)} · {fmtDuration((s.endedAt ?? s.updatedAt) - s.startedAt)}
                        {s.tags.length ? ` · ${s.tags.map((t) => `#${t}`).join(' ')}` : ''}
                      </div>
                    </div>
                    {s.live && <span className="badge live">Rec</span>}
                    <div className="text-right font-mono text-xs leading-tight">
                      <div>{s.laps} laps</div>
                      <div className="text-muted">{s.bestMs ? fmtLap(s.bestMs) : '–'}</div>
                    </div>
                  </div>
                ))}
              </div>
            ))}
        </div>
      </section>

      {/* ---------------- detail */}
      {item
        ? <Detail key={item.uid} item={item} onChanged={refresh} run={run} onDelete={() => remove([item.uid])} />
        : <section className={`${card} grid place-items-center text-muted`}>Pick a session on the left.</section>}
    </main>
  );
}

function Detail({ item, onChanged, run, onDelete }: {
  item: SessionListItem; onChanged: () => void; run: (fn: () => Promise<unknown>) => Promise<void>; onDelete: () => void;
}) {
  const [meta, setMeta] = useState<SessionMeta | null>(null);
  const [allCars, setAllCars] = useState(false);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetchMeta(item.uid).then((m) => { if (!cancelled) setMeta(m); }).catch(() => { if (!cancelled) setMeta(null); });
    return () => { cancelled = true; };
  }, [item.uid, item.updatedAt, item.laps, rev]);

  const cars = meta?.cars.filter((c) => c.laps.length && (allCars || c.isPlayer)) ?? [];
  const showCars = cars.length ? cars : (meta?.cars.filter((c) => c.laps.length) ?? []);
  const fastest = Math.min(...(meta?.cars.flatMap((c) => c.laps.filter((l) => l.valid && l.timeMs > 0).map((l) => l.timeMs)) ?? []), Infinity);

  return (
    <section className={`${card} flex min-h-0 flex-col gap-3 overflow-auto`}>
      <div className="flex flex-wrap items-center gap-2">
        {item.live ? <span className="badge live">Recording</span> : <span className="badge">Ended</span>}
        <div className="text-lg font-bold">{trackName(item.trackId)}</div>
        <div className="text-muted">{typeName(item.sessionType)}</div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className="btn sm" disabled={!item.laps} onClick={() => openInCompare(item.uid)}>Compare</button>
          <a className="btn sm no-underline" href={exportUrls.lapsCsv(item.uid)} download>Laps CSV</a>
          <a className="btn sm no-underline" href={exportUrls.sessionJson(item.uid)} download title="Everything in this session, to back it up or move it to another machine">Export JSON</a>
          {item.live && <ConfirmButton label="End" confirm="End it?" onConfirm={() => run(() => closeSession(item.uid))} title="Stop recording. The session stays stored." />}
          <ConfirmButton label="Delete" confirm="Delete for good?" onConfirm={onDelete}
            title={item.live ? 'Deletes the session being recorded, and stops recording it' : 'Delete this session and its traces'} />
        </div>
      </div>

      <Notes key={item.uid} item={item} onSaved={onChanged} run={run} />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        <Fact k="Started" v={new Date(item.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} />
        <Fact k="Duration" v={fmtDuration((item.endedAt ?? item.updatedAt) - item.startedAt)} />
        <Fact k="Weather" v={meta?.weather != null ? WEATHER[meta.weather] ?? '—' : '–'} />
        <Fact k="Track length" v={meta ? `${meta.trackLength} m` : '–'} />
        <Fact k="Laps stored" v={String(item.laps)} />
        <Fact k="Cars" v={meta ? String(meta.cars.filter((c) => c.laps.length).length) : '–'} />
        <Fact k="Your best" v={item.bestMs ? fmtLap(item.bestMs) : '–'} />
        <Fact k="Session id" v={item.uid} mono />
      </dl>

      <div className="flex items-center gap-3">
        <div className={label}>Laps</div>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={allCars} onChange={(e) => setAllCars(e.target.checked)} /> All cars
        </label>
        <span className="text-xs text-muted">Delete a lap you don't want to count (a cut, an off, a flashback). It also removes its trace.</span>
      </div>
      <div className="min-h-[160px] overflow-auto rounded-lg border border-border">
        <table className="sess-table">
          <thead>
            <tr>
              {allCars && <th>Car</th>}
              <th className="num">Lap</th><th className="num">Time</th><th className="num">S1</th><th className="num">S2</th><th className="num">S3</th>
              <th>Tyre</th><th className="num">Fuel kg</th><th className="num">Wear</th><th className="num">Pos</th><th />
            </tr>
          </thead>
          <tbody>
            {!meta && <tr><td colSpan={11} className="text-muted">Loading…</td></tr>}
            {meta && !showCars.length && <tr><td colSpan={11} className="text-muted">No laps yet.</td></tr>}
            {showCars.flatMap((c) => c.laps.map((l) => {
              const t = l.tyreVisual != null ? TYRES[l.tyreVisual] : undefined;
              const best = c.bestLap === l.lap;
              return (
                <tr key={`${c.idx}-${l.lap}`}>
                  {allCars && <td className={c.isPlayer ? 'font-semibold' : ''}>{c.name}</td>}
                  <td className="num mono">{l.lap}</td>
                  <td className={`num mono ${!l.valid ? 'text-neg line-through' : l.timeMs === fastest ? 'text-best' : best ? 'text-pos' : ''}`}>{fmtLap(l.timeMs)}</td>
                  <td className="num mono">{fmtSector(l.s1)}</td>
                  <td className="num mono">{fmtSector(l.s2)}</td>
                  <td className="num mono">{fmtSector(l.s3)}</td>
                  <td>{t ? <><span className="font-mono font-bold" style={{ color: t.color }}>{t.label}</span><span className="ml-1 text-xs text-muted">{l.tyreAge}L</span></> : <span className="text-muted">–</span>}
                    {l.pitted && <span className="pit ml-1">PIT</span>}</td>
                  <td className="num mono">{l.fuelEnd != null ? l.fuelEnd.toFixed(1) : '–'}</td>
                  <td className="num mono" style={{ color: l.wearAvg != null ? wearColor(l.wearAvg) : undefined }}>{l.wearAvg != null ? `${l.wearAvg.toFixed(0)}%` : '–'}</td>
                  <td className="num mono">{l.position ?? '–'}</td>
                  <td className="actions">
                    <button className="btn sm" disabled={!l.hasTrace} title={l.hasTrace ? 'Open this lap in Compare' : 'This lap has no stored trace'}
                      onClick={() => openInCompare(item.uid, { car: c.idx, lap: l.lap })}>Compare</button>
                    <ConfirmButton label="Delete" confirm="Sure?" title="Delete this lap and its trace"
                      onConfirm={() => run(async () => { await deleteLap(item.uid, c.idx, l.lap); setRev((r) => r + 1); })} />
                  </td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Fact({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className={label}>{k}</dt>
      <dd className={`truncate ${mono ? 'font-mono text-xs' : ''}`} title={v}>{v}</dd>
    </div>
  );
}

/** Name, tags and notes. Saved when a field loses focus (or Enter in a tag). */
function Notes({ item, onSaved, run }: { item: SessionListItem; onSaved: () => void; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [name, setName] = useState(item.name);
  const [notes, setNotes] = useState(item.notes);
  const [tags, setTags] = useState(item.tags);
  const [tag, setTag] = useState('');
  const [saved, setSaved] = useState(false);
  // Reflect a change made elsewhere (another device), unless this form has unsaved edits.
  const pristine = useRef(true);
  useEffect(() => {
    if (!pristine.current) return;
    setName(item.name); setNotes(item.notes); setTags(item.tags);
  }, [item.name, item.notes, item.tags]);

  const save = (patch: { name?: string; notes?: string; tags?: string[] }) => {
    pristine.current = true;
    run(async () => { await patchSession(item.uid, patch); setSaved(true); setTimeout(() => setSaved(false), 1500); onSaved(); });
  };
  const addTag = () => {
    const t = tag.trim().replace(/^#/, '').slice(0, 40);
    setTag('');
    if (!t || tags.includes(t)) return;
    const next = [...tags, t];
    setTags(next);
    save({ tags: next });
  };

  return (
    <div className="flex flex-col gap-2">
      <input className="select !max-w-none text-base font-semibold" placeholder={`Name (${trackName(item.trackId)} · ${typeName(item.sessionType)})`}
        value={name} maxLength={120}
        onChange={(e) => { pristine.current = false; setName(e.target.value); }}
        onBlur={() => { if (name.trim() !== item.name) save({ name }); }} />
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <span key={t} className="chip">#{t}
            <button className="ml-1.5 text-muted hover:text-neg" title="Remove tag"
              onClick={() => { const next = tags.filter((x) => x !== t); setTags(next); save({ tags: next }); }}>×</button>
          </span>
        ))}
        <input className="select w-32" placeholder="Add tag" value={tag} maxLength={40} onChange={(e) => setTag(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }} onBlur={addTag} />
        {saved && <span className="text-xs text-pos">Saved</span>}
      </div>
      <textarea className="select !max-w-none min-h-16 resize-y" placeholder="Notes: setup, conditions, what you were testing…" value={notes}
        onChange={(e) => { pristine.current = false; setNotes(e.target.value); }}
        onBlur={() => { if (notes !== item.notes) save({ notes }); }} />
    </div>
  );
}
