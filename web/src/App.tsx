import { useStore } from './store';
import { TopBar } from './components/TopBar';
import { Events } from './components/Events';
import { Live } from './views/Live';
import { Compare } from './views/Compare';
import { Race } from './views/Race';
import { Sessions } from './views/Sessions';

export function App() {
  const view = useStore((s) => s.view);
  return (
    <div className="app">
      <TopBar />
      {view === 'live' ? <Live /> : view === 'race' ? <Race /> : view === 'sessions' ? <Sessions /> : <Compare />}
      <Events />
    </div>
  );
}
