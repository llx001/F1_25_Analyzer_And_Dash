export function fmtLap(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '–:––.–––';
  const m = Math.floor(ms / 60000);
  const s = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  return `${m}:${s}`;
}

export function fmtSector(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '––.–––';
  return ms >= 60000 ? fmtLap(ms) : (ms / 1000).toFixed(3);
}

export function fmtDelta(sec: number | null | undefined, digits = 3): string {
  if (sec == null || !isFinite(sec)) return '±–.–––';
  return `${sec >= 0 ? '+' : '−'}${Math.abs(sec).toFixed(digits)}`;
}

export function fmtClock(sec: number | undefined): string {
  if (sec == null) return '––:––';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Tyre surface/inner temp → color. */
export function tyreTempColor(t: number): string {
  if (t <= 0) return 'var(--muted)';
  if (t < 70) return '#3b82f6';
  if (t < 85) return '#22d3ee';
  if (t < 105) return '#22c55e';
  if (t < 115) return '#f59e0b';
  return '#ef4444';
}

export function brakeTempColor(t: number): string {
  if (t < 200) return '#3b82f6';
  if (t < 450) return '#22d3ee';
  if (t < 850) return '#22c55e';
  if (t < 1000) return '#f59e0b';
  return '#ef4444';
}

export const wearColor = (w: number) => (w < 25 ? '#22c55e' : w < 50 ? '#eab308' : w < 70 ? '#f97316' : '#ef4444');

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
