// Mini-sector dominance map: the track is split into segments, each colored by whichever lap
// was faster through it. Both cars are drawn at the playback time.
import { useEffect, useRef } from 'react';
import type { LapTrace } from '../../../../shared/types';
import type { Corner } from '../../../../shared/corners';
import { A_COLOR, B_COLOR } from './colors';
import { atTime, type TimeIndex } from '../../trace';
import { usePlayback } from '../../playback';

const SEGMENTS = 30;

interface Props {
  trA: LapTrace | null; trB: LapTrace | null; ixA: TimeIndex | null; ixB: TimeIndex | null; corners: Corner[];
}

export function CompareMap(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext('2d')!;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { trA, trB, ixA, ixB, corners } = live.current;
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const base = trA ?? trB;
      if (!base) return;

      const xs = base.ch.x, zs = base.ch.z;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < base.n; i++) {
        const x = xs[i], z = zs[i];
        if (x == null || z == null) continue;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (!isFinite(minX)) return;
      const pad = 24; // room for corner labels
      const s = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
      const ox = (w - (maxX - minX) * s) / 2, oz = (h - (maxZ - minZ) * s) / 2;
      const px = (x: number) => (x - minX) * s + ox, pz = (z: number) => (z - minZ) * s + oz;

      // Segment colors: who was faster through each mini-sector
      const seg = Math.ceil(base.n / SEGMENTS);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let k = 0; k < SEGMENTS; k++) {
        const i0 = k * seg, i1 = Math.min(base.n - 1, (k + 1) * seg);
        let color = '#374151';
        if (trA && trB) {
          const span = (tr: LapTrace) => {
            const t = tr.ch.time;
            let a = i0; while (a < i1 && t[a] == null) a++;
            let b = i1; while (b > a && t[b] == null) b--;
            return b > a ? { a, b, dt: t[b]! - t[a]! } : null;
          };
          const sa = span(trA), sb = span(trB);
          if (sa && sb) {
            // normalise to the same distance in case the spans differ slightly
            const ra = sa.dt / (sa.b - sa.a), rb = sb.dt / (sb.b - sb.a);
            color = Math.abs(ra - rb) < 0.05 ? '#6b7280' : ra < rb ? A_COLOR : B_COLOR;
          }
        }
        ctx.beginPath();
        let pen = false;
        for (let i = i0; i <= i1; i++) {
          const x = xs[i], z = zs[i];
          if (x == null || z == null) { pen = false; continue; }
          if (!pen) { ctx.moveTo(px(x), pz(z)); pen = true; } else ctx.lineTo(px(x), pz(z));
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.stroke();
      }

      // Start/finish
      const i0 = xs.findIndex((x) => x != null);
      if (i0 >= 0) { ctx.fillStyle = '#fff'; ctx.fillRect(px(xs[i0]!) - 3, pz(zs[i0]!) - 3, 6, 6); }

      // Corner names next to the apex, pushed outwards from the track's centre
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const c of corners) {
        const i = Math.round(c.apex / base.binM);
        const x = xs[i], z = zs[i];
        if (x == null || z == null) continue;
        const dx = x - cx, dz = z - cz, len = Math.hypot(dx, dz) || 1;
        ctx.fillStyle = c.flat ? '#6b7280' : '#9ca3af';
        ctx.fillText(c.name, px(x) + (dx / len) * 14, pz(z) + (dz / len) * 14);
      }
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';

      // Cars at playback time
      const t = usePlayback.getState().t;
      const dot = (ix: TimeIndex | null, color: string, label: string) => {
        const p = ix && atTime(ix, t);
        if (!p || !isFinite(p.x)) return;
        ctx.beginPath();
        ctx.arc(px(p.x), pz(p.z), 6, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#0b0d10'; ctx.stroke();
        ctx.fillStyle = color; ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.fillText(label, px(p.x) + 9, pz(p.z) + 4);
      };
      dot(ixB, B_COLOR, 'B');
      dot(ixA, A_COLOR, 'A');
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="panel cmp-map">
      <div className="panel-title">
        Track <span className="muted small">segment color = faster lap (<span style={{ color: A_COLOR }}>A</span> /{' '}
        <span style={{ color: B_COLOR }}>B</span>)</span>
      </div>
      <canvas ref={canvas} className="trackmap-canvas" />
    </div>
  );
}
