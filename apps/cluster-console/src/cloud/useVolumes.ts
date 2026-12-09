import { useCallback, useEffect, useRef, useState } from 'react';

import { getVolumes, type CloudVolumes } from '~/api/cloud';
import { ApiError, type ConsoleApi } from '~/api/client';

export interface Volumes {
  /** The first read has finished (it may have failed). */
  loaded: boolean;
  /** The last read; null until one worked. */
  data: CloudVolumes | null;
  /** Why the last read failed; null when it worked. */
  error: unknown;
  refresh: () => void;
}

/** One operator's weights volumes, read once and again on `refresh` (after a change). */
export function useVolumes(api: ConsoleApi, onUnauthorized?: () => void): Volumes {
  // The latest handler, so a new one does not restart the read.
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [data, setData] = useState<CloudVolumes | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    getVolumes(api, ctl.signal)
      .then((r) => {
        if (ctl.signal.aborted) return;
        setData({ ...r, volumes: r.volumes ?? [], providers: r.providers ?? [] });
        setError(null);
        setLoaded(true);
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        if (e instanceof ApiError && e.isUnauthorized) unauthorized.current?.();
        setError(e);
        setLoaded(true);
      });
    return () => ctl.abort();
  }, [api, tick]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { loaded, data, error, refresh };
}
