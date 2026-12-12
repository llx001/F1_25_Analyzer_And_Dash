import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { laps } from '../laps';
import { teamColor } from '../../../shared/constants';

// Flip if a track renders mirrored: game world X/Z are drawn as canvas X/Y.
const FLIP_X = false;
const FLIP_Z = false;

export function TrackMap({ full }: { full?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext('2d')!;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const snap = useStore.getState().snap;
      const cars = snap?.cars ?? [];
      const pts = laps.outline.filter(Boolean) as [number, number][];
      const all = pts.length > 20 ? pts : cars.map((c) => [c.x, c.z] as [number, number]);
      if (!all.length) {
        ctx.fillStyle = '#6b7280';
        ctx.font = '12px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('Track map builds as cars drive', w / 2, h / 2);
        return;
      }

      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of all) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const pad = 18;
      const scale = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
      const ox = (w - (maxX - minX) * scale) / 2, oz = (h - (maxZ - minZ) * scale) / 2;
      const px = (x: number) => (FLIP_X ? maxX - x : x - minX) * scale + ox;
      const pz = (z: number) => (FLIP_Z ? maxZ - z : z - minZ) * scale + oz;

      // Outline
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const path = () => {
        ctx.beginPath();
        let pen = false;
        for (const p of laps.outline) {
          if (!p) { pen = false; continue; }
          if (!pen) { ctx.moveTo(px(p[0]), pz(p[1])); pen = true; } else ctx.lineTo(px(p[0]), pz(p[1]));
        }
      };
      path(); ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 9; ctx.stroke();
      path(); ctx.strokeStyle = '#374151'; ctx.lineWidth = 2; ctx.stroke();

      // Start/finish
      const sf = laps.outline.find(Boolean);
      if (sf) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(px(sf[0]) - 3, pz(sf[1]) - 3, 6, 6);
      }

      // Cars (player last so it sits on top)
      const sorted = [...cars].sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer));
      for (const c of sorted) {
        if (c.x === 0 && c.z === 0) continue;
        const x = px(c.x), y = pz(c.z);
        ctx.beginPath();
        ctx.arc(x, y, c.isPlayer ? 7 : 5, 0, Math.PI * 2);
        ctx.fillStyle = teamColor(c.teamId);
        ctx.fill();
        if (c.isPlayer) { ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); }
        ctx.fillStyle = c.isPlayer ? '#fff' : '#9ca3af';
        ctx.font = `${c.isPlayer ? 'bold ' : ''}10px ui-monospace, monospace`;
        ctx.textAlign = 'left';
        ctx.fillText(String(c.position), x + 8, y + 3);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className={`panel trackmap ${full ? 'full' : ''}`}>
      <div className="panel-title">Track</div>
      <canvas ref={canvas} className="trackmap-canvas" />
    </div>
  );
}
