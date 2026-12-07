/** Load and reload tasks as the screens read them: phase, elapsed time, what to offer next. */
import { ApiError } from '../api/client';
import type { LastWorking, ModelTask, ReloadBody } from '~/api/modelControl';
import { toDeviceNumbers } from './overrides';

export type Phase = 'working' | 'ready' | 'rolled_back' | 'failed';

/**
 * working: the node is unloading and loading (the backend does not split the
 * steps). ready: completed. rolled_back: failed, and the previous settings came
 * back on their own. failed: failed, and the model may be unloaded.
 */
export function phaseOf(task: Pick<ModelTask, 'status' | 'rolled_back'>): Phase {
  if (task.status === 'completed') return 'ready';
  if (task.status === 'failed') return task.rolled_back ? 'rolled_back' : 'failed';
  return 'working';
}

/** `45 s`, `3 min 10 s`, `1 h 2 min` between two instants (never negative). */
export function elapsed(startedAt: string, now: number): string {
  const s = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  if (Number.isNaN(s)) return '';
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** A reload that puts the model back on what last ran ready, or null when nothing is recorded. */
export function revertBody(lw: LastWorking | null | undefined): ReloadBody | null {
  if (!lw) return null;
  const body: ReloadBody = {};
  if (lw.device_ids && lw.device_ids.length > 0) body.device_ids = toDeviceNumbers(lw.device_ids);
  if (lw.overrides) body.overrides = lw.overrides;
  return body;
}

/** The revert is offered after a failure that was not rolled back, when something is recorded. */
export function canRevert(
  task: Pick<ModelTask, 'status' | 'rolled_back'>,
  lw: LastWorking | null | undefined,
): boolean {
  return phaseOf(task) === 'failed' && revertBody(lw) !== null;
}

export const NOT_CONFIGURED = 'Model control is not configured on this cluster';

/**
 * An error from a model-control call in words for the screen. A 503 from a
 * change (load, reload, unload) is shown as the backend lacking its operator
 * key, as the backend documents; the detail follows so a resource manager that
 * is down is not hidden.
 */
export function describeError(e: unknown, write: boolean): { title: string; detail?: string } {
  if (!(e instanceof ApiError)) return { title: e instanceof Error ? e.message : String(e) };
  switch (e.code) {
    case 'node_offline':
      return { title: 'The node is offline', detail: 'Nothing can change until its reports resume.' };
    case 'model_busy':
      return { title: 'The model is loading or unloading', detail: 'Wait for it to finish, then try again.' };
    case 'model_loaded':
      return { title: 'The model is already on this node', detail: 'Change it from its Settings.' };
    case 'model_not_loaded':
      return { title: 'The model is not loaded', detail: 'Load it from the node.' };
    case 'source_unavailable':
      return write
        ? { title: NOT_CONFIGURED, detail: e.message }
        : { title: 'The resource manager did not answer', detail: e.message };
    case 'not_found':
      return { title: 'Not found', detail: e.message };
    case 'bad_request':
      return { title: 'The backend refused these settings', detail: e.message };
  }
  return { title: e.message };
}
