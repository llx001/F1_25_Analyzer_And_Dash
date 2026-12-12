import { VoiceReference, VoiceUnlock } from './views/VoiceScreen';
import { Component, useEffect, type ReactNode } from 'react';
import { peekBar, useStore } from './store';
import { screenOf } from './routes';
import { screenComponent } from './screens';
import { TopBar } from './components/TopBar';
import { Events } from './components/Events';
import { Home } from './views/Home';

/** A crash in one screen shows a message instead of blanking the whole app; switching screen resets it. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    return this.state.error
      ? <main className="grid place-items-center p-6 text-center"><div><div className="text-lg font-bold text-neg">This screen crashed</div>
          <div className="mt-2 font-mono text-sm text-muted">{this.state.error.message}</div>
          <button className="btn mt-4" onClick={() => this.setState({ error: null })}>Try again</button></div></main>
      : this.props.children;
  }
}

export function App() {
  const route = useStore((s) => s.route);
  const kiosk = useStore((s) => s.kiosk);
  const peek = useStore((s) => s.peek);
  const dash = !!screenOf(route)?.dash;
  const hideBar = kiosk && dash && !peek;

  // Kiosk: Esc shows or hides the bar (the top-left corner works by touch).
  useEffect(() => {
    if (!kiosk || !dash) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') peekBar(!useStore.getState().peek); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kiosk, dash]);

  const Screen = route.mode ? screenComponent(route) : Home;
  return (
    <div className={`app ${hideBar ? 'no-bar' : ''}`}>
      {hideBar ? <button className="kiosk-corner" aria-label="Show the menu bar" title="Tap for the menu (Esc)" onClick={() => peekBar(true)} /> : <TopBar />}
      <Boundary key={`${route.mode}/${route.screen}`}>{Screen ? <Screen /> : <Home />}</Boundary>
      <Events />
      <VoiceUnlock />
      <VoiceReference />
    </div>
  );
}
