// Home menu: one big tile per mode, listing its screens. Sized to be tapped on a tablet.
import { MODES } from '../routes';
import { go, useStore } from '../store';
import { SESSION_TYPES, TRACKS } from '../../../shared/constants';

export function Home() {
  const sess = useStore((s) => s.snap?.session ?? null);
  const live = useStore((s) => s.snap?.live ?? false);
  return (
    <main className="flex min-h-0 flex-col gap-4 overflow-auto p-4 md:p-8">
      <div>
        <div className="text-2xl font-bold tracking-wide">What are you doing?</div>
        <div className="mt-1 text-muted">
          {live && sess
            ? <>In the game now: {TRACKS[sess.trackId] ?? `track ${sess.trackId}`}, {SESSION_TYPES[sess.sessionType] ?? 'unknown session'}.</>
            : 'Waiting for the game. This device remembers the screen you pick.'}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {MODES.map((m) => (
          <section key={m.id} className="flex flex-col rounded-2xl border border-border bg-panel p-5">
            <button className="w-full cursor-pointer border-0 bg-transparent p-0 text-left text-text" onClick={() => go(m.id, m.screens[0].id)}>
              <div className="text-xl font-bold">{m.label}</div>
              <div className="text-sm text-muted">{m.blurb}</div>
            </button>
            <div className="mt-4 flex flex-col gap-2">
              {m.screens.map((s) => (
                <button key={s.id} onClick={() => go(m.id, s.id)}
                  className="cursor-pointer rounded-xl border border-border bg-panel-2 px-4 py-3 text-left text-text hover:border-accent active:bg-white/5">
                  <div className="font-semibold">{s.label}</div>
                  <div className="text-xs text-muted">{s.desc}</div>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
