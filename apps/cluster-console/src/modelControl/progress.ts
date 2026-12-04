/** A model's load progress as the screens show it: the steps strip and the one-line state. */
import type { LoadProgress, LoadStep as EngineStep, ModelLoad } from '~/api/modelControl';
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

/** True when the node says which step the load is on (an older node does not) and it has not failed. */
export function hasPhase(load: ModelLoad | undefined): load is ModelLoad {
  return load?.phase === 'downloading' || load?.phase === 'loading';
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

/** Percent of the weights fetched, 0 to 100; null while the node has no total (the total is an estimate, so it is clamped). */
export function downloadPercent(load: ModelLoad | undefined): number | null {
  const d = load?.download;
  return d && d.total > 0 ? wholePercent((d.done / d.total) * 100) : null;
}

const STEP_WORDS: Record<EngineStep['name'], string> = {
  weights: 'Loading weights',
  compile: 'Compiling',
  cuda_graphs: 'Capturing CUDA graphs',
  kv_cache: 'Allocating the KV cache',
  starting: 'Starting',
};

/** `Loading weights 127 of 282`: the engine's step with its counter when it has one; null when it reports none. */
export function stepWords(step: EngineStep | undefined): string | null {
  if (!step) return null;
  const words = STEP_WORDS[step.name] ?? step.name;
  return step.total !== undefined && step.done !== undefined ? `${words} ${step.done} of ${step.total}` : words;
}

/**
 * The two steps of a load in progress from what the node reports: Downloading
 * weights (percent, bytes, bar) and Loading engine (the engine's step, else time
 * since the phase began), then Ready, which the node does not report as a load.
 * Null when the node reports no load or reports `error` (the failure panel shows
 * that); the screen then keeps its elapsed-time view.
 */
export function loadSteps(load: ModelLoad | undefined, now: number): LoadStep[] | null {
  if (!hasPhase(load)) return null;
  const rank = load.phase === 'downloading' ? 0 : 1;
  const stateOf = (i: number): StepState => (i < rank ? 'done' : i === rank ? 'current' : 'todo');
  const since = elapsed(load.started_at, now);

  const pct = downloadPercent(load);
  const download: LoadStep = {
    key: 'download',
    label: 'Downloading weights',
    state: stateOf(0),
    detail:
      rank === 0
        ? load.download && load.download.total > 0
          ? `${pct ?? 0}% · ${gigabytes(load.download.done, load.download.total)}`
          : since
            ? `Started ${since} ago`
            : 'Fetching the model files'
        : 'Weights are on the node.',
    percent: rank === 0 && load.download && load.download.total > 0 ? (pct ?? 0) : null,
  };
  const step = stepWords(load.step);
  const engine: LoadStep = {
    key: 'engine',
    label: 'Loading engine',
    state: stateOf(1),
    detail: rank === 1 ? (step ?? (since ? `Started ${since} ago` : 'Starting the engine')) : null,
    percent: null,
  };
  const ready: LoadStep = {
    key: 'ready',
    label: 'Ready',
    state: 'todo',
    detail: 'Waits for the engine to accept requests.',
    percent: null,
  };
  return [download, engine, ready];
}

/**
 * The state of an instance in one line while it loads: `Downloading weights 42%`
 * or `Loading`; null when the node reports no load, or one that is not in
 * progress, so the caller keeps its own words.
 */
export function phaseWords(load: ModelLoad | undefined): string | null {
  if (load?.phase === 'downloading') {
    const pct = downloadPercent(load);
    return pct === null ? 'Downloading weights' : `Downloading weights ${pct}%`;
  }
  if (load?.phase === 'loading') return 'Loading';
  return null;
}

/**
 * The task's own load when it has one, else the model's (the settings read)
 * when that is a load in progress; a model's `error` may be from before this
 * task, so it is not borrowed.
 */
export function pickProgress(task: LoadProgress, fallback?: LoadProgress | null): ModelLoad | undefined {
  if (task.load) return task.load;
  return phaseWords(fallback?.load) !== null ? fallback?.load : undefined;
}

/** The last engine lines of a load, trimmed; null when there are none. */
export function logTail(load: ModelLoad | undefined): string | null {
  const t = load?.engine?.log_tail.replace(/\s+$/, '');
  return t ? t : null;
}
