// Voice: the spoken race engineer. Switch it on only on the device with the speakers or headset
// (usually the game PC); every other device stays silent but still shows the log of calls.
import { useEffect, useState } from 'react';
import { CATEGORIES, useVoice, type Category } from '../voice';
import { card, label } from '../ui/style';
import { RefSelector, readRefMode, selectorsMounted, useReference } from '../components/RefSelector';
import { useStore } from '../store';
import { laps } from '../laps';

export const VOICE_REF_KEY = 'voiceRefMode';

function useVoices() {
  const [list, setList] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const upd = () => setList(speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')));
    upd();
    speechSynthesis.addEventListener('voiceschanged', upd);
    return () => speechSynthesis.removeEventListener('voiceschanged', upd);
  }, []);
  return list;
}

export function VoiceScreen() {
  const v = useVoice();
  const voices = useVoices();
  const s = v.settings;
  const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <main className="grid min-h-0 grid-cols-1 gap-2 overflow-auto p-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col gap-2">
        <section className={`${card} flex flex-col gap-3`}>
          <div className="flex items-center gap-4">
            <button onClick={() => { v.update({ enabled: !s.enabled }); if (!s.enabled) v.test('Voice on'); }}
              className={`rounded-xl border-2 px-6 py-4 text-xl font-bold ${s.enabled ? 'border-pos bg-pos/15 text-pos' : 'border-border bg-panel-2 text-muted'}`}>
              {s.enabled ? '🔊 Speaking on this device' : '🔇 Silent on this device'}
            </button>
            <div className="text-sm text-muted">
              Saved for this browser only. Turn it on on the machine with your headset or speakers (the game PC) and leave
              it off everywhere else. Every device still shows the log.
            </div>
          </div>
          {!v.supported && <div className="text-neg">This browser can't speak (no speech synthesis). Use Chrome, Edge or Safari.</div>}
          {s.enabled && !v.unlocked && <div className="rounded-lg bg-amber-400/15 px-3 py-2 text-amber-300">Click anywhere on this page once: browsers only allow speech after you've interacted with the page.</div>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-muted">Voice
              <select className="select" value={s.voice} onChange={(e) => v.update({ voice: e.target.value })}>
                <option value="">Browser default (English)</option>
                {voices.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name} · {x.lang}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">Volume {Math.round(s.volume * 100)}%
              <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => v.update({ volume: Number(e.target.value) })} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">Speed {s.rate.toFixed(2)}×
              <input type="range" min={0.7} max={1.6} step={0.05} value={s.rate} onChange={(e) => v.update({ rate: Number(e.target.value) })} />
            </label>
          </div>
          <div><button className="btn" onClick={() => v.test()}>Test voice</button></div>
        </section>

        <section className={card}>
          <div className={`${label} mb-2`}>What to call out</div>
          <div className="flex flex-col gap-2">
            {(Object.keys(CATEGORIES) as Category[]).map((k) => (
              <label key={k} className="flex cursor-pointer items-start gap-3 rounded-lg bg-panel-2 px-3 py-2">
                <input type="checkbox" className="mt-1" checked={s.cats[k]} onChange={(e) => v.update({ cats: { ...s.cats, [k]: e.target.checked } })} />
                <span>
                  <span className="font-semibold">{CATEGORIES[k].label}</span>
                  <span className="block text-xs text-muted">{CATEGORIES[k].example}</span>
                  {k === 'corners' && (
                    <span className="mt-1 flex items-center gap-2 text-xs text-muted" onClick={(e) => e.preventDefault()}>
                      In races
                      <select className="select" value={s.raceCorners} onChange={(e) => v.update({ raceCorners: e.target.value as typeof s.raceCorners })}>
                        <option value="summary">once per lap: where most time went</option>
                        <option value="live">after every corner (0.15 s or more lost)</option>
                        <option value="off">off</option>
                      </select>
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Corner coaching compares with</span>
            <RefSelector storageKey={VOICE_REF_KEY} fallback="best" />
            <span className="text-xs text-muted">{laps.refLabel ? `loaded: ${laps.refLabel}` : 'no lap loaded yet: finish a lap'}</span>
          </div>
          <div className="mt-1 text-xs text-muted">
            The reference belongs to this device. On screens with their own picker (Race dash, Trial coach, Delta) that
            one is used; everywhere else, this one. Flags interrupt anything else being said.
          </div>
        </section>
      </div>

      <section className={`${card} flex min-h-[20rem] flex-col`}>
        <div className={`${label} mb-2`}>Engineer log <span className="font-normal normal-case tracking-normal">· newest first · 🔊 = spoken on this device</span></div>
        {!v.log.length ? <div className="text-sm text-muted">Nothing called yet. Calls appear here as you drive.</div> : (
          <ul className="min-h-0 flex-1 overflow-auto font-mono text-sm">
            {v.log.map((c) => (
              <li key={c.id} className="flex gap-3 border-b border-white/5 py-1">
                <span className="shrink-0 text-muted">{time(c.t)}</span>
                <span className="w-16 shrink-0 text-xs leading-5 text-muted">{c.cat}</span>
                <span className={c.cat === 'flags' ? 'text-amber-300' : ''}>{c.text}</span>
                {c.spoken && <span className="ml-auto">🔊</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

/** Shown on top of every screen when voice is on but the browser hasn't allowed speech yet. */
export function VoiceUnlock() {
  const v = useVoice();
  if (!v.settings.enabled || v.unlocked || !v.supported) return null;
  return (
    <button onClick={() => v.test('Voice on')}
      className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full border border-amber-400 bg-amber-400/90 px-5 py-2 font-bold text-black shadow-lg">
      🔊 Tap to start the voice engineer
    </button>
  );
}

/** Top bar toggle for this device. */
export function VoiceToggle() {
  const v = useVoice();
  const on = v.settings.enabled;
  return (
    <button className={`btn ${on ? 'active' : ''}`} title="Spoken calls on this device only (Voice screen for settings)"
      onClick={() => { v.update({ enabled: !on }); if (!on) v.test('Voice on'); }}>
      {on ? '🔊 Voice' : '🔇 Voice'}
    </button>
  );
}

/**
 * Mounted once in the app: while speech is on and the current screen has no reference picker, keep this
 * device's reference lap loaded, so corner coaching works on a machine that only has the Voice screen open.
 */
export function VoiceReference() {
  const v = useVoice();
  const route = useStore((s) => s.route);
  // Checked in an effect: the screen's own pickers register in theirs, which run before this one.
  const [free, setFree] = useState(false);
  useEffect(() => { setFree(selectorsMounted() === 0); }, [route]);
  const enabled = free && v.settings.enabled && v.settings.cats.corners;
  useReference(readRefMode(VOICE_REF_KEY, 'best'), enabled);
  return null;
}
