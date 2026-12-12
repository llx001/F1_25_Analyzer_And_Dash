// Track map for the Race dash: the part of the lap already driven is painted by where time was gained
// (green) or lost (red) against the reference lap, every 25 m. Corner names sit at the apexes, the
// reference lap runs along as a ghost dot, and the cars directly ahead and behind are ringed.
import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { laps } from '../laps';
import { race } from '../race';
import { trial } from '../trial';
import { BIN_M, teamColor } from '../../../shared/constants';

const STEP = 5; // bins per coloured piece (25 m)
const FULL_MS = 40; // ms gained/lost over one piece for full colour

export function DeltaMap() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext('2d')!;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const out = laps.outline;
      const pts = out.filter(Boolean) as [number, number][];
      if (pts.length < 20) {
        ctx.fillStyle = '#6b7280'; ctx.font = '12px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('Track map builds as cars drive', w / 2, h / 2);
        return;
      }
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of pts) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
      const pad = 22;
      const sc = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
      const ox = (w - (maxX - minX) * sc) / 2, oz = (h - (maxZ - minZ) * sc) / 2;
      const X = (x: number) => (x - minX) * sc + ox, Z = (z: number) => (z - minZ) * sc + oz;
      const lw = Math.max(5, Math.min(12, Math.min(w, h) / 45));

      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // base track
      ctx.beginPath();
      let pen = false;
      for (const p of out) {
        if (!p) { pen = false; continue; }
        if (!pen) { ctx.moveTo(X(p[0]), Z(p[1])); pen = true; } else ctx.lineTo(X(p[0]), Z(p[1]));
      }
      ctx.strokeStyle = '#232a35'; ctx.lineWidth = lw + 4; ctx.stroke();
      ctx.strokeStyle = '#2f3846'; ctx.lineWidth = lw; ctx.stroke();

      // delta paint, driven part of this lap
      const cur = laps.cur.time, ref = laps.ref.time;
      const upto = laps.dist >= 0 ? Math.min(out.length - 1, Math.floor(laps.dist / BIN_M)) : -1;
      let prevD: number | null = null, prevB = 0;
      for (let b = 0; b <= upto; b += STEP) {
        const d = cur[b] != null && ref[b] != null ? cur[b]! - ref[b]! : null;
        if (d != null && prevD != null) {
          const g = d - prevD, a = Math.min(1, Math.abs(g) / FULL_MS);
          ctx.beginPath();
          let started = false;
          for (let i = prevB; i <= b; i++) {
            const p = out[i]; if (!p) continue;
            if (!started) { ctx.moveTo(X(p[0]), Z(p[1])); started = true; } else ctx.lineTo(X(p[0]), Z(p[1]));
          }
          ctx.strokeStyle = Math.abs(g) < 3 ? 'rgba(148,163,184,0.55)' : g > 0 ? `rgba(239,68,68,${0.35 + a * 0.65})` : `rgba(34,197,94,${0.35 + a * 0.65})`;
          ctx.lineWidth = lw; ctx.stroke();
        }
        if (d != null) { prevD = d; prevB = b; }
      }

      // start/finish line
      const sf = out.find(Boolean);
      if (sf) { ctx.fillStyle = '#fff'; ctx.fillRect(X(sf[0]) - 3, Z(sf[1]) - 3, 6, 6); }

      // corner names at the apexes, pushed outwards from the track centre
      const cx = w / 2, cz = h / 2;
      ctx.font = `bold ${Math.max(9, Math.min(13, lw * 1.2))}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const c of trial.corners) {
        const p = out[Math.round(c.apex / BIN_M)];
        if (!p) continue;
        const x = X(p[0]), z = Z(p[1]);
        const dx = x - cx, dz = z - cz, n = Math.hypot(dx, dz) || 1;
        ctx.fillStyle = 'rgba(203,213,225,0.75)';
        ctx.fillText(c.name, x + (dx / n) * (lw + 10), z + (dz / n) * (lw + 10));
      }

      // ghost: where the reference lap was at this lap time
      const snap = useStore.getState().snap;
      const t = snap?.player.lap?.currentLapTimeMs ?? 0;
      if (t > 0 && ref.length) {
        let gb = -1;
        for (let i = 0; i < ref.length; i++) { const v = ref[i]; if (v != null && v <= t) gb = i; else if (v != null && v > t) break; }
        const p = gb >= 0 ? out[gb] : null;
        if (p) {
          ctx.beginPath(); ctx.arc(X(p[0]), Z(p[1]), lw * 0.7, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(168,85,247,0.35)'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#a855f7'; ctx.stroke();
        }
      }

      // cars, player last
      const cars = [...(snap?.cars ?? [])].sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer));
      const near = new Set([race.ahead?.car.idx, race.behind?.car.idx]);
      for (const c of cars) {
        if (c.x === 0 && c.z === 0) continue;
        const x = X(c.x), z = Z(c.z), r = c.isPlayer ? lw * 0.85 : near.has(c.idx) ? lw * 0.65 : lw * 0.45;
        ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2);
        ctx.fillStyle = teamColor(c.teamId); ctx.globalAlpha = c.isPlayer || near.has(c.idx) ? 1 : 0.6; ctx.fill(); ctx.globalAlpha = 1;
        if (c.isPlayer) { ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); }
        else if (near.has(c.idx)) {
          ctx.lineWidth = 2; ctx.strokeStyle = c.idx === race.ahead?.car.idx ? '#22c55e' : '#ef4444'; ctx.stroke();
          ctx.fillStyle = '#e5e7eb'; ctx.font = 'bold 11px ui-monospace, monospace'; ctx.textAlign = 'left';
          ctx.fillText(`P${c.position}`, x + r + 3, z);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvas} className="h-full w-full" />;
}
