import { describe, expect, it } from 'vitest';

import {
  gigabytes,
  hasPhase,
  loadSteps,
  logTail,
  phaseWords,
  pickProgress,
  stepPercent,
  stepWords,
  stuckMinutes,
  wholePercent,
} from './progress';

const now = Date.parse('2026-12-01T10:03:00Z');
const started = '2026-12-01T10:00:00Z';
const dl = {
  phase: 'downloading' as const,
  phase_started_at: started,
  progress: { bytes_done: 13_400_000_000, bytes_total: 31_800_000_000, percent: 42.14 },
};

describe('loadSteps', () => {
  it('is null without a phase, so the screen keeps its old view', () => {
    expect(loadSteps({}, now)).toBeNull();
    expect(loadSteps({ phase_started_at: started }, now)).toBeNull();
  });
  it('is null on error: the failure panel shows that', () => {
    expect(loadSteps({ phase: 'error' }, now)).toBeNull();
  });
  it('downloading: percent, bytes and a bar on the first step', () => {
    const s = loadSteps(dl, now)!;
    expect(s.map((x) => x.state)).toEqual(['current', 'todo', 'todo']);
    expect(s[0].detail).toBe('42% · 13.4 of 31.8 GB');
    expect(s[0].percent).toBe(42);
    expect(s[1].percent).toBeNull();
  });
  it('downloading without byte counts: no bar, time since the phase began', () => {
    const s = loadSteps({ phase: 'downloading', phase_started_at: started }, now)!;
    expect(s[0].percent).toBeNull();
    expect(s[0].detail).toBe('Started 3 min 0 s ago');
  });
  it('loading: download done, engine current with elapsed time', () => {
    const s = loadSteps({ phase: 'loading', phase_started_at: '2026-12-01T10:02:15Z' }, now)!;
    expect(s.map((x) => x.state)).toEqual(['done', 'current', 'todo']);
    expect(s[1].detail).toBe('Started 45 s ago');
  });
  it('ready: all done', () => {
    expect(loadSteps({ phase: 'ready' }, now)!.map((x) => x.state)).toEqual(['done', 'done', 'done']);
  });
  it('a malformed start time does not print NaN', () => {
    const s = loadSteps({ phase: 'loading', phase_started_at: 'soon' }, now)!;
    expect(s[1].detail).toBe('Starting the engine');
  });
});

describe('phaseWords', () => {
  it('says the phase of a loading instance', () => {
    expect(phaseWords(dl)).toBe('Downloading weights 42%');
    expect(phaseWords({ phase: 'downloading' })).toBe('Downloading weights');
    expect(phaseWords({ phase: 'loading' })).toBe('Loading');
  });
  it('leaves ready, error and absent to the caller', () => {
    expect(phaseWords({ phase: 'ready' })).toBeNull();
    expect(phaseWords({ phase: 'error' })).toBeNull();
    expect(phaseWords({})).toBeNull();
  });
});

describe('numbers', () => {
  it('formats bytes in GB', () => {
    expect(gigabytes(500_000_000, 1_200_000_000)).toBe('0.5 of 1.2 GB');
    expect(gigabytes(12_000_000_000, 80_000_000_000)).toBe('12.0 of 80.0 GB');
  });
  it('clamps percent', () => {
    expect(wholePercent(101)).toBe(100);
    expect(wholePercent(-3)).toBe(0);
    expect(wholePercent(NaN)).toBeNull();
    expect(wholePercent(undefined)).toBeNull();
  });
});

describe('pickProgress / logTail / hasPhase', () => {
  it('prefers the task, falls back to the settings read', () => {
    expect(pickProgress(dl, { phase: 'loading' })).toBe(dl);
    expect(pickProgress({}, { phase: 'loading' })).toEqual({ phase: 'loading' });
    expect(pickProgress({}, { phase: 'ready' })).toEqual({});
    const t = {};
    expect(pickProgress(t, {})).toBe(t);
  });
  it('trims the log and treats blank as none', () => {
    expect(logTail({ engine_log_tail: 'a\nb\n\n' })).toBe('a\nb');
    expect(logTail({ engine_log_tail: '  \n' })).toBeNull();
    expect(logTail({})).toBeNull();
  });
  it('knows a phase', () => {
    expect(hasPhase({ phase: 'loading' })).toBe(true);
    expect(hasPhase({ phase: 'error' })).toBe(false);
    expect(hasPhase({})).toBe(false);
  });
});

describe('engine step', () => {
  const eng = { phase: 'loading' as const, phase_started_at: '2026-12-01T10:00:00Z' };
  it('words the step and its counter', () => {
    expect(stepWords({ step: 'weights', step_done: 127, step_total: 282 })).toBe('Loading weights 127/282');
    expect(stepWords({ step: 'cuda_graphs', step_done: 30, step_total: 67 })).toBe('Capturing CUDA graphs 30/67');
    expect(stepWords({ step: 'compile' })).toBe('Compiling the model');
    expect(stepWords({})).toBeNull();
    expect(stepPercent({ step_done: 127, step_total: 282 })).toBe(45);
    expect(stepPercent({ step: 'compile' } as never)).toBeNull();
  });
  it('the engine step carries the counter, a bar and the step name otherwise with elapsed time', () => {
    const counted = loadSteps({ ...eng, step: 'weights', step_done: 127, step_total: 282 }, now)![1];
    expect(counted.detail).toBe('Loading weights 127/282');
    expect(counted.percent).toBe(45);
    const named = loadSteps({ ...eng, phase_started_at: '2026-12-01T10:02:15Z', step: 'compile' }, now)![1];
    expect(named.detail).toBe('Compiling the model · 45 s');
    expect(named.percent).toBeNull();
    expect(phaseWords({ ...eng, step: 'compile' })).toBe('Compiling the model');
  });
  it('warns after five silent minutes, from the last output else from the phase start', () => {
    const at = (iso: string) => Date.parse(iso);
    expect(stuckMinutes({ ...eng, last_output_at: '2026-12-01T10:00:00Z' }, at('2026-12-01T10:04:59Z'))).toBeNull();
    expect(stuckMinutes({ ...eng, last_output_at: '2026-12-01T10:00:00Z' }, at('2026-12-01T10:07:30Z'))).toBe(7);
    expect(stuckMinutes(eng, at('2026-12-01T10:09:00Z'))).toBe(9);
    expect(stuckMinutes({ phase: 'loading' }, at('2026-12-01T10:09:00Z'))).toBeNull();
    expect(stuckMinutes({ ...eng, phase: 'downloading' }, at('2026-12-01T10:30:00Z'))).toBeNull();
    const warned = loadSteps({ ...eng, last_output_at: '2026-12-01T09:50:00Z' }, now)![1];
    expect(warned.warning).toBe('No progress for 13 min — may be stuck');
    expect(loadSteps({ ...eng, last_output_at: '2026-12-01T10:02:30Z' }, now)![1].warning).toBeNull();
  });
});
