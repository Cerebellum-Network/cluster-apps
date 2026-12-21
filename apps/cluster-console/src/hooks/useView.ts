import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, type Params } from '~/api/client';
import { useSession } from '~/session/SessionProvider';

export interface View<T> {
  data: T | null;
  error: ApiError | Error | null;
  loading: boolean;
  updatedAt: Date | null;
  refresh: () => void;
}

/**
 * Reads one named view from the console backend, and again every `everyMs`
 * (0 = only on demand). Keeps the last good data while a refresh runs; a 401
 * ends the session.
 */
export function useView<T>(path: string, params?: Params, everyMs = 30_000): View<T> {
  const { api } = useSession();
  const key = path + JSON.stringify(params ?? {});
  return usePoll<T>(
    key,
    api,
    (signal) =>
      api.get<T>(path, params, signal).catch((e: unknown) => {
        if (e instanceof ApiError && e.isUnauthorized) {
          window.dispatchEvent(new Event('cluster-console:session-expired'));
        }
        throw e;
      }),
    everyMs,
  );
}

/**
 * Reads `load`, and again every `everyMs` (0 = only on demand), while the tab
 * shows. `key` names what is read: a new key drops the old data; `dep` reloads
 * it (a new client). Keeps the last good data while a refresh runs.
 */
export function usePoll<T>(
  key: string,
  dep: unknown,
  load: (signal: AbortSignal) => Promise<T>,
  everyMs = 30_000,
): View<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [tick, setTick] = useState(0);
  const keyRef = useRef(key);

  useEffect(() => {
    if (keyRef.current !== key) {
      keyRef.current = key;
      setData(null);
    }
    const ctl = new AbortController();
    setLoading(true);
    load(ctl.signal)
      .then((d) => {
        setData(d);
        setError(null);
        setUpdatedAt(new Date());
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => !ctl.signal.aborted && setLoading(false));
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dep, key, tick]);

  useEffect(() => {
    if (!everyMs) return;
    // Polling pauses while the tab is hidden and catches up when it shows again.
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') setTick((n) => n + 1);
    }, everyMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [everyMs, key]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, updatedAt, refresh };
}
