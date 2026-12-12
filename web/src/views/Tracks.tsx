// Track database browser (read only): what the seed says about each circuit and what has been recorded
// from driving it. Editing (corners, sectors, DRS zones) comes with the dev tools.
import { useEffect, useMemo, useState } from 'react';
import { fetchTracks, reloadTrack } from '../api';
import { useStore } from '../store';
import { card, label } from '../ui/style';
import type { TrackDetail, TrackInfo } from '../../../shared/types';

const fmt = (v: number | null, unit = '') => (v == null ? '–' : `${v}${unit}`);
const drsCount = (d: TrackInfo['drsZones']) => (d == null ? null : Array.isArray(d) ? d.length : d);

export function Tracks() {
  const [tracks, setTracks] = useState<TrackInfo[] | null>(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const rev = useStore((s) => s.sessionsRev); // a finished lap may have recorded something
  const current = useStore((s) => s.snap?.session?.trackId);

  useEffect(() => {
    fetchTracks().then((t) => { setTracks(t); setError(''); }).catch((e: Error) => setError(e.message));
  }, [rev]);
  useEffect(() => { if (sel == null && tracks?.length) setSel(current != null && tracks.some((t) => t.id === current) ? current : tracks[0].id); }, [tracks, sel, current]);

  const shown = useMemo(() => (tracks ?? []).filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase())), [tracks, q]);
  const recorded = tracks?.filter((t) => t.source === 'recorded').length ?? 0;

  return (
    <main className="grid min-h-0 gap-2 p-2 lg:grid-cols-[minmax(0,1fr)_420px]">
      <section className={`${card} flex flex-col !p-0`}>
        <div className="flex shrink-0 items-center gap-3 border-b border-border p-2">
          <input className="select" placeholder="Filter tracks" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="text-muted">{tracks ? `${tracks.length} tracks · ${recorded} with recorded data` : ''}</span>
          <span className="ml-auto text-xs text-muted">Seed values are approximate. Driving a track records its outline, sector starts and length.</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {error && !tracks ? <div className="p-3 text-neg">Could not load tracks: {error}</div> : !tracks ? <div className="p-3 text-muted">Loading…</div> : (
            <table className="sess-table">
              <thead>
                <tr><th>Track</th><th className="num">Length</th><th className="num">Turns</th><th className="num">Race laps</th>
                  <th className="num">DRS</th><th className="num">Pit loss</th><th className="num">S2 / S3 start</th><th>Outline</th><th>Data</th></tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className={`cursor-pointer ${t.id === sel ? 'live' : ''}`} onClick={() => setSel(t.id)}>
                    <td className="font-semibold">{t.name}{t.id === current && <span className="badge live ml-2">In game</span>}</td>
                    <td className="num mono">{fmt(t.lengthM, ' m')}</td>
                    <td className="num mono">{fmt(t.turns)}</td>
                    <td className="num mono">{fmt(t.raceLaps)}</td>
                    <td className="num mono">{fmt(drsCount(t.drsZones))}</td>
                    <td className="num mono">{fmt(t.pitLossS, ' s')}</td>
                    <td className="num mono">{t.sector2M != null || t.sector3M != null ? `${fmt(t.sector2M)} / ${fmt(t.sector3M)}` : '–'}</td>
                    <td>{t.hasOutline ? '✓' : '–'}</td>
                    <td><span className="badge">{t.source}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <Detail id={sel} info={tracks?.find((t) => t.id === sel) ?? null} />
    </main>
  );
}

function Detail({ id, info }: { id: number | null; info: TrackInfo | null }) {
  const [t, setT] = useState<TrackDetail | null>(null);
  useEffect(() => {
    setT(null);
    if (id == null) return;
    let cancelled = false;
    // Always ask again: the cached copy would hide a recording made since it was loaded.
    reloadTrack(id).then((x) => { if (!cancelled) setT(x); }).catch(() => {});
    return () => { cancelled = true; };
  }, [id, info?.updatedAt]);
  if (id == null || !info) return <section className={card} />;
  const src = (field: string) => (info.recorded.includes(field) ? 'recorded' : 'seed');
  const rows: [string, string, string][] = [
    ['Length', fmt(info.lengthM, ' m'), src('lengthM')],
    ['Turns', fmt(info.turns), src('turns')],
    ['Race laps (100%)', fmt(info.raceLaps), src('raceLaps')],
    ['DRS zones', fmt(drsCount(info.drsZones)), src('drsZones')],
    ['Pit lane loss', fmt(info.pitLossS, ' s'), src('pitLossS')],
    ['Sector 2 starts', fmt(info.sector2M, ' m'), info.sector2M == null ? 'unknown' : src('sector2M')],
    ['Sector 3 starts', fmt(info.sector3M, ' m'), info.sector3M == null ? 'unknown' : src('sector3M')],
    ['Corners', info.corners ? String(info.corners) : 'none stored (detected per lap)', info.corners ? 'recorded' : 'unknown'],
  ];
  return (
    <section className={`${card} flex flex-col gap-3 overflow-auto`}>
      <div>
        <div className="text-xl font-bold">{info.name}</div>
        <div className="text-sm text-muted">Track id {info.id}{info.country ? ` · ${info.country}` : ''}</div>
      </div>
      <Outline t={t} />
      <dl className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-4 gap-y-1.5">
        {rows.map(([k, v, s]) => (
          <div key={k} className="contents">
            <dt className={label}>{k}</dt>
            <dd className="font-mono">{v}</dd>
            <dd><span className={`badge ${s === 'recorded' ? 'live' : ''}`}>{s}</span></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The recorded outline, drawn to fit. */
function Outline({ t }: { t: TrackDetail | null }) {
  const pts = t?.outline;
  if (!pts?.length) {
    return (
      <div className="grid h-56 place-items-center rounded-lg border border-dashed border-border text-center text-sm text-muted">
        {t ? 'No outline yet. Complete a clean lap of this track and it is recorded.' : 'Loading…'}
      </div>
    );
  }
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const pad = 14, W = 380, H = 260;
  const s = Math.min((W - pad * 2) / (maxX - minX || 1), (H - pad * 2) / (maxZ - minZ || 1));
  const ox = (W - (maxX - minX) * s) / 2, oz = (H - (maxZ - minZ) * s) / 2;
  const P = pts.map(([x, z]) => `${((x - minX) * s + ox).toFixed(1)},${((z - minZ) * s + oz).toFixed(1)}`);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg bg-panel-2">
      <polygon points={P.join(' ')} fill="none" stroke="#374151" strokeWidth="7" strokeLinejoin="round" />
      <polygon points={P.join(' ')} fill="none" stroke="#9ca3af" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x={Number(P[0].split(',')[0]) - 4} y={Number(P[0].split(',')[1]) - 4} width="8" height="8" fill="#fff" />
    </svg>
  );
}
