/** A bar growing left (gaining, green) or right (losing, red) from the middle. `scale` = seconds at full width. */
export function DeltaBar({ delta, scale = 1, size = 'md' }: { delta: number | null; scale?: number; size?: 'md' | 'lg' | 'xl' }) {
  const w = delta == null ? 0 : Math.min(1, Math.abs(delta) / scale) * 50;
  const box = size === 'xl' ? 'mt-4 h-8 max-w-none' : size === 'lg' ? 'mt-3 h-3 max-w-xl' : 'mt-2 h-2.5 max-w-md';
  const tick = size === 'xl' ? 'top-[-6px] h-[44px]' : size === 'lg' ? 'top-[-3px] h-[18px]' : 'top-[-3px] h-4';
  return (
    <div className={`relative mx-auto w-full rounded bg-white/5 ${box}`}>
      <div className={`absolute left-1/2 w-px bg-white/30 ${tick}`} />
      {delta != null && (
        <div className={`absolute top-0 h-full rounded ${delta <= 0 ? 'right-1/2 bg-pos' : 'left-1/2 bg-neg'}`} style={{ width: `${w}%` }} />
      )}
    </div>
  );
}
