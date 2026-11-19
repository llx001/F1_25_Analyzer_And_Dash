import { useStore } from './store';
import { TopBar } from './components/TopBar';
import { Events } from './components/Events';
import { Live } from './views/Live';
import { Compare } from './views/Compare';

export function App() {
  const view = useStore((s) => s.view);
  return (
    <div className="app">
      <TopBar />
      {view === 'live' ? <Live /> : <Compare />}
      <Events />
    </div>
  );
}
