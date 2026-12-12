import { useEffect, useState } from 'react';
import { fetchSessions } from './api';
import { useStore } from './store';
import type { SessionFilter, SessionListItem } from '../../shared/types';

/** The stored sessions, refetched whenever the server reports a change (one started, ended or was deleted). */
export function useSessions(filter?: SessionFilter) {
  const rev = useStore((s) => s.sessionsRev);
  const updated = useStore((s) => s.liveMeta?.updatedAt); // lap counts of the live session
  const [list, setList] = useState<SessionListItem[] | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(filter ?? {});
  useEffect(() => {
    let cancelled = false;
    fetchSessions(JSON.parse(key) as SessionFilter)
      .then((l) => { if (!cancelled) { setList(l); setError(''); } })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [rev, updated, tick, key]);
  return { list, error, refresh: () => setTick((t) => t + 1), setList };
}
