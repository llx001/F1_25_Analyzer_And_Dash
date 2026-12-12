// Class strings shared by the Tailwind screens.
export const label = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-muted';
export const card = 'rounded-xl border border-border bg-panel p-3 min-h-0 min-w-0';
/** Green when a delta is a gain (<= 0), red when it is a loss. */
export const deltaCls = (d: number | null | undefined) => (d == null ? 'text-muted' : d <= 0 ? 'text-pos' : 'text-neg');
