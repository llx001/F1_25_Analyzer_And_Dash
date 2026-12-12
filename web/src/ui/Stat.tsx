/** A small tile: caption over a value. */
export function Stat({ k, v, cls = '', big }: { k: string; v: string; cls?: string; big?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-panel-2 px-2 py-1.5 text-center">
      <div className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</div>
      <div className={`truncate font-mono font-bold ${big ? 'text-xl' : 'text-base'} ${cls}`}>{v}</div>
    </div>
  );
}
