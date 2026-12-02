/** A model's load progress as the screens show it: the steps strip and the one-line state. */
import type { LoadProgress, LoadStepName } from '~/api/modelControl';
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
  /** A warning under the step (the engine has been silent for a while); null when there is none. */
  warning?: string | null;
}

/** The engine's silence after which a load is called possibly stuck. */
export const STUCK_MS = 5 * 60_000;

const STEP_WORDS: Record<LoadStepName, string> = {
  weights: 'Loading weights',
  compile: 'Compiling the model',
  cuda_graphs: 'Capturing CUDA graphs',
  kv_cache: 'Sizing the KV cache',
  starting: 'Starting the engine',
};

/** The engine's step as a line: `Loading weights 127/282`, or just the step name when it has no counter. Null when the node reports none. */
export function stepWords(p: Pick<LoadProgress, 'step' | 'step_done' | 'step_total'>): string | null {
  if (!p.step || !(p.step in STEP_WORDS)) return null;
  const name = STEP_WORDS[p.step];
  return p.step_total && p.step_total > 0 ? `${name} ${p.step_done ?? 0}/${p.step_total}` : name;
}

/** 0 to 100 of the engine's step counter; null when the step has none. */
export function stepPercent(p: Pick<LoadProgress, 'step_done' | 'step_total'>): number | null {
  return p.step_total && p.step_total > 0 ? wholePercent(((p.step_done ?? 0) / p.step_total) * 100) : null;
}

/**
 * Whole minutes the engine has been silent while it starts, once that is over
 * five: from its last output, else from when the phase began. Null otherwise
 * (not the engine's phase, an older node that reports neither time, or still
 * within five minutes).
 */
export function stuckMinutes(
  p: Pick<LoadProgress, 'phase' | 'last_output_at' | 'phase_started_at'>,
  now: number,
): number | null {
  if (p.phase !== 'loading') return null;
  const since = Date.parse(p.last_output_at ?? p.phase_started_at ?? '');
  if (Number.isNaN(since)) return null;
  const silent = now - since;
  return silent > STUCK_MS ? Math.floor(silent / 60_000) : null;
}

/** `No progress for 7 min — may be stuck`. */
export const stuckWords = (minutes: number) => `No progress for ${minutes} min — may be stuck`;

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
  const stepLine = rank === 1 ? stepWords(p) : null;
  const stuck = stuckMinutes(p, now);
  const engine: LoadStep = {
    key: 'engine',
    label: 'Loading engine',
    state: stateOf(1),
    detail:
      rank === 1
        ? stepLine
          ? p.step_total && p.step_total > 0
            ? stepLine
            : since
              ? `${stepLine} · ${since}`
              : stepLine
          : since
            ? `Started ${since} ago`
            : 'Starting the engine'
        : rank > 1
          ? 'Engine is up.'
          : null,
    percent: rank === 1 ? stepPercent(p) : null,
    warning: rank === 1 && stuck !== null ? stuckWords(stuck) : null,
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
  if (p.phase === 'loading') return stepWords(p) ?? 'Loading';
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
