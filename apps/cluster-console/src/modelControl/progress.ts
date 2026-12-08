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
  /** A warning under the step (the engine has been silent for a while); null when there is none. */
  warning?: string | null;
}

/** The engine's silence after which a load is called possibly stuck. */
export const STUCK_MS = 5 * 60_000;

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
  compile: 'Compiling the model',
  cuda_graphs: 'Capturing CUDA graphs',
  kv_cache: 'Sizing the KV cache',
  starting: 'Starting the engine',
};

/** The engine's step as a line: `Loading weights 127/282`, or just the step name when it has no counter. Null when the node reports none. */
export function stepWords(step: EngineStep | undefined): string | null {
  if (!step || !(step.name in STEP_WORDS)) return null;
  const words = STEP_WORDS[step.name];
  return step.total !== undefined && step.total > 0 ? `${words} ${step.done ?? 0}/${step.total}` : words;
}

/** 0 to 100 of the engine's step counter; null when the step has none. */
export function stepPercent(step: EngineStep | undefined): number | null {
  return step?.total !== undefined && step.total > 0 ? wholePercent(((step.done ?? 0) / step.total) * 100) : null;
}

/**
 * Whole minutes the engine has been silent while it starts, once that is over
 * five: from its last output, else from when the phase began. Null otherwise
 * (not the engine's phase, or still within five minutes).
 */
export function stuckMinutes(load: ModelLoad | undefined, now: number): number | null {
  if (load?.phase !== 'loading') return null;
  const since = Date.parse(load.engine?.last_output_at ?? load.started_at);
  if (Number.isNaN(since)) return null;
  const silent = now - since;
  return silent > STUCK_MS ? Math.floor(silent / 60_000) : null;
}

/** `No progress for 7 min — may be stuck`. */
export const stuckWords = (minutes: number) => `No progress for ${minutes} min — may be stuck`;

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
  const stepLine = rank === 1 ? stepWords(load.step) : null;
  const stuck = stuckMinutes(load, now);
  const counted = load.step?.total !== undefined && load.step.total > 0;
  const engine: LoadStep = {
    key: 'engine',
    label: 'Loading engine',
    state: stateOf(1),
    detail:
      rank === 1
        ? stepLine
          ? counted
            ? stepLine
            : since
              ? `${stepLine} · ${since}`
              : stepLine
          : since
            ? `Started ${since} ago`
            : 'Starting the engine'
        : null,
    percent: rank === 1 ? stepPercent(load.step) : null,
    warning: rank === 1 && stuck !== null ? stuckWords(stuck) : null,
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
  if (load?.phase === 'loading') return stepWords(load.step) ?? 'Loading';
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
