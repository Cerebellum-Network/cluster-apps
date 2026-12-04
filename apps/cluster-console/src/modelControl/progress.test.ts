import { describe, expect, it } from 'vitest';

import type { ModelLoad } from '~/api/modelControl';
import {
  downloadPercent,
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
const dl: ModelLoad = {
  phase: 'downloading',
  started_at: started,
  download: { done: 13_400_000_000, total: 31_800_000_000 },
};

describe('loadSteps', () => {
  it('is null without a load, so the screen keeps its old view', () => {
    expect(loadSteps(undefined, now)).toBeNull();
  });
  it('is null on error: the failure panel shows that', () => {
    expect(loadSteps({ phase: 'error', started_at: started }, now)).toBeNull();
  });
  it('downloading: percent, bytes and a bar on the first step', () => {
    const s = loadSteps(dl, now)!;
    expect(s.map((x) => x.state)).toEqual(['current', 'todo', 'todo']);
    expect(s[0].detail).toBe('42% · 13.4 of 31.8 GB');
    expect(s[0].percent).toBe(42);
    expect(s[1].percent).toBeNull();
  });
  it('downloading without byte counts: no bar, time since the phase began', () => {
    const s = loadSteps({ phase: 'downloading', started_at: started }, now)!;
    expect(s[0].percent).toBeNull();
    expect(s[0].detail).toBe('Started 3 min 0 s ago');
  });
  it('downloaded past the estimate: the bar stops at 100', () => {
    const s = loadSteps({ phase: 'downloading', started_at: started, download: { done: 1200, total: 1000 } }, now)!;
    expect(s[0].percent).toBe(100);
  });
  it('loading: download done, engine current with elapsed time', () => {
    const s = loadSteps({ phase: 'loading', started_at: '2026-12-01T10:02:15Z' }, now)!;
    expect(s.map((x) => x.state)).toEqual(['done', 'current', 'todo']);
    expect(s[1].detail).toBe('Started 45 s ago');
  });
  it('loading: the engine step with its counter replaces the elapsed time', () => {
    const s = loadSteps(
      { phase: 'loading', started_at: started, step: { name: 'weights', done: 127, total: 282 } },
      now,
    )!;
    expect(s[1].detail).toBe('Loading weights 127/282');
  });
  it('a malformed start time does not print NaN', () => {
    const s = loadSteps({ phase: 'loading', started_at: 'soon' }, now)!;
    expect(s[1].detail).toBe('Starting the engine');
  });
});

describe('stepWords', () => {
  it('names the step, with its counter when it has one', () => {
    expect(stepWords({ name: 'cuda_graphs', done: 30, total: 67 })).toBe('Capturing CUDA graphs 30/67');
    expect(stepWords({ name: 'compile' })).toBe('Compiling the model');
    expect(stepWords(undefined)).toBeNull();
  });
});

describe('phaseWords', () => {
  it('says the phase of a loading instance', () => {
    expect(phaseWords(dl)).toBe('Downloading weights 42%');
    expect(phaseWords({ phase: 'downloading', started_at: started })).toBe('Downloading weights');
    expect(phaseWords({ phase: 'loading', started_at: started })).toBe('Loading');
  });
  it('leaves error and absent to the caller', () => {
    expect(phaseWords({ phase: 'error', started_at: started })).toBeNull();
    expect(phaseWords(undefined)).toBeNull();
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
  it('computes the download percent, null without a total', () => {
    expect(downloadPercent(dl)).toBe(42);
    expect(downloadPercent({ phase: 'downloading', started_at: started, download: { done: 5, total: 0 } })).toBeNull();
    expect(downloadPercent({ phase: 'loading', started_at: started })).toBeNull();
    expect(downloadPercent(undefined)).toBeNull();
  });
});

describe('pickProgress / logTail / hasPhase', () => {
  const loading: ModelLoad = { phase: 'loading', started_at: started };
  it('prefers the task, falls back to the settings read', () => {
    expect(pickProgress({ load: dl }, { load: loading })).toBe(dl);
    expect(pickProgress({}, { load: loading })).toBe(loading);
    expect(pickProgress({}, { load: { phase: 'error', started_at: started } })).toBeUndefined();
    expect(pickProgress({}, {})).toBeUndefined();
  });
  it('trims the log and treats blank as none', () => {
    const withTail = (log_tail: string): ModelLoad => ({
      phase: 'error',
      started_at: started,
      engine: { last_line: '', log_tail },
    });
    expect(logTail(withTail('a\nb\n\n'))).toBe('a\nb');
    expect(logTail(withTail('  \n'))).toBeNull();
    expect(logTail(loading)).toBeNull();
    expect(logTail(undefined)).toBeNull();
  });
  it('knows a load in progress', () => {
    expect(hasPhase(loading)).toBe(true);
    expect(hasPhase({ phase: 'error', started_at: started })).toBe(false);
    expect(hasPhase(undefined)).toBe(false);
  });
});

describe('engine step', () => {
  const eng: ModelLoad = { phase: 'loading', started_at: '2026-12-01T10:00:00Z' };
  it('words the step and its counter', () => {
    expect(stepWords({ name: 'weights', done: 127, total: 282 })).toBe('Loading weights 127/282');
    expect(stepPercent({ name: 'weights', done: 127, total: 282 })).toBe(45);
    expect(stepPercent({ name: 'compile' })).toBeNull();
  });
  it('the engine step carries the counter, a bar and the step name otherwise with elapsed time', () => {
    const counted = loadSteps({ ...eng, step: { name: 'weights', done: 127, total: 282 } }, now)![1];
    expect(counted.detail).toBe('Loading weights 127/282');
    expect(counted.percent).toBe(45);
    const named = loadSteps({ ...eng, started_at: '2026-12-01T10:02:15Z', step: { name: 'compile' } }, now)![1];
    expect(named.detail).toBe('Compiling the model · 45 s');
    expect(named.percent).toBeNull();
    expect(phaseWords({ ...eng, step: { name: 'compile' } })).toBe('Compiling the model');
  });
  it('warns after five silent minutes, from the last output else from the phase start', () => {
    const at = (iso: string) => Date.parse(iso);
    const spoke = (last_output_at: string): ModelLoad => ({
      ...eng,
      engine: { last_line: 'x', log_tail: 'x', last_output_at },
    });
    expect(stuckMinutes(spoke('2026-12-01T10:00:00Z'), at('2026-12-01T10:04:59Z'))).toBeNull();
    expect(stuckMinutes(spoke('2026-12-01T10:00:00Z'), at('2026-12-01T10:07:30Z'))).toBe(7);
    expect(stuckMinutes(eng, at('2026-12-01T10:09:00Z'))).toBe(9);
    expect(stuckMinutes({ ...eng, started_at: 'soon' }, at('2026-12-01T10:09:00Z'))).toBeNull();
    expect(stuckMinutes({ ...eng, phase: 'downloading' }, at('2026-12-01T10:30:00Z'))).toBeNull();
    expect(stuckMinutes(undefined, at('2026-12-01T10:30:00Z'))).toBeNull();
    expect(loadSteps(spoke('2026-12-01T09:50:00Z'), now)![1].warning).toBe('No progress for 13 min — may be stuck');
    expect(loadSteps(spoke('2026-12-01T10:02:30Z'), now)![1].warning).toBeNull();
  });
});
