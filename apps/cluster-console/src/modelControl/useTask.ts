import { useEffect, useState } from 'react';

import { ApiError } from '~/api/client';
import { getTask, type ModelTask } from '~/api/modelControl';
import { useSession } from '~/session/SessionProvider';

export const POLL_MS = 2_000;

export interface TaskState {
  task: ModelTask | null;
  /** The last read failed (the task keeps what it had). A 404 means the resource manager forgot it. */
  error: ApiError | Error | null;
  now: number;
}

/**
 * Follows a load or reload task: reads it every 2 s until it completed or
 * failed. A read that fails is retried; the screen keeps the last state.
 * `seed` is the task the POST answered with.
 */
export function useTask(seed: ModelTask | null): TaskState {
  const { api } = useSession();
  const [task, setTask] = useState<ModelTask | null>(seed);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const id = seed?.task_id ?? null;

  useEffect(() => {
    setTask(seed);
    setError(null);
    if (!id) return;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const t = await getTask(api, id, ctl.signal);
        if (ctl.signal.aborted) return;
        setTask(t);
        setError(null);
        if (t.status !== 'loading') return;
      } catch (e) {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        if (e instanceof ApiError && e.status === 404) return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      ctl.abort();
      if (timer) clearTimeout(timer);
    };
    // The seed object is new per POST; its id is what identifies the task.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, id]);

  const working = task?.status === 'loading';
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [working]);

  return { task, error, now };
}
