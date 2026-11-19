import { useEffect, useState } from 'react';
import { useStore } from '../store';

const TTL = 8000;

export function Events() {
  const events = useStore((s) => s.events);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  const now = Date.now();
  const visible = events.filter((e) => now - e.t < TTL).slice(-4);
  return (
    <div className="events">
      {visible.map((e) => (
        <div key={`${e.t}-${e.code}`} className={`event ev-${e.code}`}>
          <span className="ev-code mono">{e.code}</span>{e.text}
        </div>
      ))}
    </div>
  );
}
