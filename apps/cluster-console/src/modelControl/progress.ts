/** A model's load progress as the screens show it: the steps strip and the one-line state. */
import type { LoadProgress } from '~/api/modelControl';
import { elapsed } from './task';

export type StepState = 'done' | 'current' | 'todo';

export interface LoadStep {
  key: 'download' | 'engine' | 'ready';
  label: string;
  state: StepState;
  /** The line under the label; null when there is none. */
  detail: string | null;
  /** 0 to 100 for a bar; null when the step has none. */
  percent: number | null;
}

/** True when the node says which step the load is on (an older node does not). */
export function hasPhase(p: Pick<LoadProgress, 'phase'>): boolean {
  return p.phase === 'downloading' || p.phase === 'loading' || p.phase === 'ready';
}

const gb = (n: number) => (n / 1e9).toFixed(1);

/** `12.4 of 31.8 GB`; both in decimal GB, as the node counts bytes. */
export function gigabytes(done: number, total: number): string {
  return `${gb(done)} of ${gb(total)} GB`;
}

/** 0 to 100, whole number, clamped; null when not a number. */
export function wholePercent(p: number | null | undefined): number | null {
  if (typeof p !== 'number' || !Number.isFinite(p)) return null;
  return Math.round(Math.min(100, Math.max(0, p)));
}

/**
 * The three steps of a load from what the node reports: Downloading weights
 * (percent, bytes, bar), Loading engine (time since the phase began), Ready.
 * Null when the node reports no phase or reports `error` (the failure panel
 * shows that); the screen then keeps its elapsed-time view.
 */
export function loadSteps(p: LoadProgress, now: number): LoadStep[] | null {
  if (!hasPhase(p)) return null;
  const rank = p.phase === 'downloading' ? 0 : p.phase === 'loading' ? 1 : 2;
  const stateOf = (i: number): StepState => (i < rank ? 'done' : i === rank ? 'current' : 'todo');
  const since = p.phase_started_at ? elapsed(p.phase_started_at, now) : '';

  const pct = p.phase === 'downloading' ? wholePercent(p.progress?.percent) : null;
  const download: LoadStep = {
    key: 'download',
    label: 'Downloading weights',
    state: stateOf(0),
    detail:
      rank === 0
        ? p.progress && p.progress.bytes_total > 0
          ? `${pct ?? 0}% · ${gigabytes(p.progress.bytes_done, p.progress.bytes_total)}`
          : since
            ? `Started ${since} ago`
            : 'Fetching the model files'
        : rank > 0
          ? 'Weights are on the node.'
          : null,
    percent: rank === 0 && p.progress && p.progress.bytes_total > 0 ? (pct ?? 0) : null,
  };
  const engine: LoadStep = {
    key: 'engine',
    label: 'Loading engine',
    state: stateOf(1),
    detail: rank === 1 ? (since ? `Started ${since} ago` : 'Starting the engine') : rank > 1 ? 'Engine is up.' : null,
    percent: null,
  };
  const ready: LoadStep = {
    key: 'ready',
    label: 'Ready',
    state: rank === 2 ? 'done' : 'todo',
    detail: rank === 2 ? 'Accepting requests.' : 'Waits for the engine to accept requests.',
    percent: null,
  };
  return [download, engine, ready];
}

/**
 * The state of an instance in one line while it loads: `Downloading weights 42%`
 * or `Loading`; null when the node reports no phase, or one that is not a
 * load in progress, so the caller keeps its own words.
 */
export function phaseWords(p: LoadProgress): string | null {
  if (p.phase === 'downloading') {
    const pct = wholePercent(p.progress?.percent);
    return pct === null ? 'Downloading weights' : `Downloading weights ${pct}%`;
  }
  if (p.phase === 'loading') return 'Loading';
  return null;
}

/**
 * The task's own fields when it has a phase, else the model's (the settings
 * read) when that is a load in progress; a model's `ready` or `error` may be
 * from before this task, so it is not borrowed.
 */
export function pickProgress(task: LoadProgress, fallback?: LoadProgress | null): LoadProgress {
  if (task.phase) return task;
  return fallback && phaseWords(fallback) !== null ? fallback : task;
}

/** The last engine lines of a failed load, trimmed; null when there are none. */
export function logTail(p: Pick<LoadProgress, 'engine_log_tail'>): string | null {
  const t = p.engine_log_tail?.replace(/\s+$/, '');
  return t ? t : null;
}
