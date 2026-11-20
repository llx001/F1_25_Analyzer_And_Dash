// Session manager: the session being recorded (with an End button), and every stored session
// with open / export / delete. Deleting asks for a second click instead of a browser dialog.
import { useEffect, useState } from 'react';
import { closeSession, deleteSession, exportUrls } from '../api';
import { openInCompare, setView, useStore } from '../store';
import { useSessions } from '../useSessions';
import { fmtDuration, fmtLap } from '../format';
import { SESSION_TYPES, TRACKS } from '../../../shared/constants';
import type { SessionListItem } from '../../../shared/types';

const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

/** Two-step button: the first click arms it for 3 s, the second one does the thing. */
export function ConfirmButton({ label, confirm = 'Sure?', onConfirm, title, disabled }: {
  label: string; confirm?: string; onConfirm: () => void; title?: string; disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`btn sm danger ${armed ? 'armed' : ''}`} disabled={disabled} title={title}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirm : label}
    </button>
  );
}

export function Sessions() {
  const { list, error, refresh, setList } = useSessions();
  const liveMeta = useStore((s) => s.liveMeta);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');

  // Drop selections of sessions that no longer exist
  useEffect(() => {
    if (!list) return;
    setSelected((s) => {
      const keep = new Set([...s].filter((u) => list.some((x) => x.uid === u)));
      return keep.size === s.size ? s : keep;
    });
  }, [list]);

  const run = async (fn: () => Promise<unknown>) => {
    setMsg('');
    try { await fn(); } catch (e) { setMsg((e as Error).message); }
    refresh();
  };

  const remove = (uids: string[]) => run(async () => {
    const results = await Promise.allSettled(uids.map((u) => deleteSession(u)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (useStore.getState().compareUid && uids.includes(useStore.getState().compareUid!)) useStore.setState({ compareUid: null });
    setList((l) => l && l.filter((x) => !uids.includes(x.uid)));
    setSelected(new Set());
    if (failed) throw new Error(`${failed} of ${uids.length} sessions could not be deleted`);
  });

  const toggle = (uid: string) => setSelected((s) => {
    const n = new Set(s);
    if (!n.delete(uid)) n.add(uid);
    return n;
  });

  const ended = list?.filter((s) => !s.live) ?? [];
  const allEnded = ended.length > 0 && ended.every((s) => selected.has(s.uid));
  const current = list?.find((s) => s.live);

  return (
    <div className="flex min-h-0 flex-col gap-2 p-2">
      <div className="panel flex flex-wrap items-center gap-3">
        <div className="panel-title !mb-0">Sessions</div>
        {current ? (
          <>
            <span className="badge live">Recording</span>
            <span className="font-semibold">{TRACKS[current.trackId] ?? `Track ${current.trackId}`}</span>
            <span className="text-muted">{SESSION_TYPES[current.sessionType] ?? '—'} · {current.laps} laps stored</span>
            <button className="btn sm" onClick={() => openInCompare(current.uid)}>Compare</button>
            <ConfirmButton label="End session" confirm="End it?" title="Stop recording. The session stays stored."
              onConfirm={() => run(() => closeSession(current.uid))} />
          </>
        ) : (
          <span className="text-muted">
            {liveMeta?.endedAt ? 'The current session has ended.' : 'No session is being recorded.'}{' '}
            A new one starts when the game begins a session.
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {msg && <span className="text-neg">{msg}</span>}
          {selected.size > 0 && (
            <ConfirmButton label={`Delete selected (${selected.size})`} confirm={`Delete ${selected.size} for good?`}
              onConfirm={() => remove([...selected])} />
          )}
          {ended.length > 0 && selected.size === 0 && (
            <ConfirmButton label={`Delete all ended (${ended.length})`} confirm="Delete all for good?"
              onConfirm={() => remove(ended.map((s) => s.uid))} />
          )}
        </div>
      </div>

      <div className="panel min-h-0 flex-1 overflow-auto !p-0">
        {error && !list ? (
          <div className="p-3 text-neg">Could not load sessions: {error}</div>
        ) : !list ? (
          <div className="p-3 text-muted">Loading…</div>
        ) : !list.length ? (
          <div className="p-3 text-muted">No stored sessions yet. Complete a lap and the session shows up here.</div>
        ) : (
          <table className="sess-table">
            <thead>
              <tr>
                <th className="w-6">
                  <input type="checkbox" checked={allEnded} disabled={!ended.length} title="Select all ended sessions"
                    onChange={() => setSelected(allEnded ? new Set() : new Set(ended.map((s) => s.uid)))} />
                </th>
                <th>Status</th><th>Track</th><th>Type</th><th>Started</th>
                <th className="num">Duration</th><th className="num">Laps</th><th className="num">Your best</th><th />
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <Row key={s.uid} s={s} checked={selected.has(s.uid)} onToggle={() => toggle(s.uid)}
                  onEnd={() => run(() => closeSession(s.uid))} onDelete={() => remove([s.uid])} />
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="px-1 text-[11px] text-muted">
        A session ends when the game sends Session Ended, when a new session starts, or when you press End session.
        Ended sessions keep all laps and traces. Deleting removes them from disk. <button className="underline" onClick={() => setView('live')}>Back to Live</button>
      </div>
    </div>
  );
}

function Row({ s, checked, onToggle, onEnd, onDelete }: {
  s: SessionListItem; checked: boolean; onToggle: () => void; onEnd: () => void; onDelete: () => void;
}) {
  return (
    <tr className={s.live ? 'live' : ''}>
      <td><input type="checkbox" checked={checked} onChange={onToggle} /></td>
      <td><span className={`badge ${s.live ? 'live' : ''}`}>{s.live ? 'Live' : 'Ended'}</span></td>
      <td className="font-semibold">{TRACKS[s.trackId] ?? `Track ${s.trackId}`}</td>
      <td>{SESSION_TYPES[s.sessionType] ?? '—'}</td>
      <td className="text-muted">{when(s.startedAt)}</td>
      <td className="num mono">{fmtDuration((s.endedAt ?? s.updatedAt) - s.startedAt)}</td>
      <td className="num mono">{s.laps}</td>
      <td className="num mono">{s.bestMs ? fmtLap(s.bestMs) : '–'}</td>
      <td className="actions">
        <button className="btn sm" onClick={() => openInCompare(s.uid)} disabled={!s.laps}>Compare</button>
        <a className="btn sm no-underline" href={exportUrls.lapsCsv(s.uid)} download>Laps CSV</a>
        {s.live && <ConfirmButton label="End" confirm="End it?" onConfirm={onEnd} title="Stop recording. The session stays stored." />}
        <ConfirmButton label="Delete" onConfirm={onDelete} title={s.live ? 'Deletes the session being recorded, and stops recording it' : 'Delete this session'} />
      </td>
    </tr>
  );
}
