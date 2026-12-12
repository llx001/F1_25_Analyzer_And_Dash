import { useEffect, useState } from 'react';
import { loadTrack } from './api';
import type { TrackDetail } from '../../shared/types';

/** A track from the database (null while loading, or if it is unknown). Loading registers its stored corners. */
export function useTrack(id: number | null | undefined) {
  const [track, setTrack] = useState<TrackDetail | null>(null);
  useEffect(() => {
    setTrack(null);
    if (id == null) return;
    let cancelled = false;
    loadTrack(id).then((t) => { if (!cancelled) setTrack(t); }).catch(() => {});
    return () => { cancelled = true; };
  }, [id]);
  return track;
}
