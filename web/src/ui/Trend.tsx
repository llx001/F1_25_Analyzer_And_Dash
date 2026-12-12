import { fmtDelta } from '../format';

/** "gaining / losing x s over the last 100 m" from deltaTrend(). */
export function Trend({ trend, big }: { trend: number | null; big?: boolean }) {
  const size = big ? 'text-xl h-8' : 'text-xs h-5';
  if (trend == null) return <div className={`mt-1 text-muted ${size}`}>&nbsp;</div>;
  const quiet = Math.abs(trend) < 0.005;
  return (
    <div className={`mt-1 font-mono ${size} ${quiet ? 'text-muted' : trend <= 0 ? 'text-pos' : 'text-neg'}`}>
      {quiet ? '■ holding' : trend < 0 ? '▼ gaining' : '▲ losing'} {fmtDelta(trend)} s over the last 100 m
    </div>
  );
}
