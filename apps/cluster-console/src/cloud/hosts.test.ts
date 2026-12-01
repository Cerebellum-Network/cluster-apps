import { describe, expect, it } from 'vitest';

import { ApiError } from '../api/client';
import type { CloudHost } from '~/api/cloud';
import type { NodeRow } from '~/pages/inferenceNodes';

import {
  anyTransitional,
  describeCloudError,
  estimateCost,
  formatTimeLeft,
  hostStatusWords,
  initialTtl,
  isTransitional,
  mergeHosts,
  preloadWords,
  money,
  timeLeftMs,
  ttlLabel,
  ttlOptions,
} from './hosts';

const host = (o: Partial<CloudHost> = {}): CloudHost => ({
  id: 'h1',
  provider: 'zettabyte',
  offer_id: 'zb-h100',
  label: '1 × H100 80GB',
  name: 'zb-h100-1',
  status: 'running',
  node_id: null,
  endpoint: null,
  created_at: '2026-12-01T10:00:00Z',
  expires_at: '2026-12-01T12:00:00Z',
  price_per_hour: 2.4,
  cost_so_far: 0,
  preload: null,
  error: null,
  ...o,
});

const row = (key: string): NodeRow => ({
  key,
  name: key,
  sub: null,
  provider: null,
  cards: '',
  remote: false,
  managed: true,
  up: true,
  version: null,
  lastSeen: null,
  instances: [],
  gpus: [],
});

describe('time left', () => {
  const now = Date.parse('2026-12-01T10:48:00Z');
  it('counts down to the expiry', () => {
    expect(formatTimeLeft(timeLeftMs('2026-12-01T12:00:00Z', now))).toBe('1h 12m');
    expect(formatTimeLeft(timeLeftMs('2026-12-01T11:48:00Z', now))).toBe('1h');
    expect(formatTimeLeft(timeLeftMs('2026-12-01T11:33:00Z', now))).toBe('45m');
  });
  it('says so under a minute, at the expiry and past it', () => {
    expect(formatTimeLeft(timeLeftMs('2026-12-01T10:48:30Z', now))).toBe('under 1m');
    expect(formatTimeLeft(timeLeftMs('2026-12-01T10:48:00Z', now))).toBe('now');
    expect(formatTimeLeft(timeLeftMs('2026-12-01T09:00:00Z', now))).toBe('now');
  });
  it('does not invent a time from a bad date', () => {
    expect(timeLeftMs('soon', now)).toBeNull();
    expect(formatTimeLeft(null)).toBe('—');
  });
});

describe('cost', () => {
  it('estimates a stay at the hourly price', () => {
    expect(estimateCost(2.4, 120)).toBeCloseTo(4.8);
    expect(estimateCost(3, 90)).toBeCloseTo(4.5);
  });
  it('writes money to the cent, and a tiny amount with a third digit', () => {
    expect(money(4.8)).toBe('$4.80');
    expect(money(0)).toBe('$0.00');
    expect(money(0.042)).toBe('$0.042');
    expect(money(null)).toBe('—');
  });
});

describe('auto-stop choices', () => {
  it('offers 1, 2 and 4 h up to the cap', () => {
    expect(ttlOptions(480, 60)).toEqual([60, 120, 240]);
    expect(ttlOptions(120, 60)).toEqual([60, 120]);
  });
  it('adds the configured default when it is not a standard choice', () => {
    expect(ttlOptions(480, 90)).toEqual([60, 90, 120, 240]);
  });
  it('drops a default above the cap, and offers the cap itself when it is under 1 h', () => {
    expect(ttlOptions(120, 300)).toEqual([60, 120]);
    expect(ttlOptions(30, 60)).toEqual([30]);
  });
  it('starts on the default, else the nearest below it, else the first', () => {
    expect(initialTtl([60, 120, 240], 120)).toBe(120);
    expect(initialTtl([60, 120, 240], 180)).toBe(120);
    expect(initialTtl([120, 240], 30)).toBe(120);
  });
  it('labels them', () => {
    expect(ttlLabel(120)).toBe('2 h');
    expect(ttlLabel(90)).toBe('90 min');
  });
});

describe('transitional hosts', () => {
  it('provisioning, booting and stopping change on their own', () => {
    for (const status of ['provisioning', 'booting', 'stopping'] as const) {
      expect(isTransitional(host({ status }))).toBe(true);
    }
  });
  it('running waits for its node; once joined, or stopped or failed, it is settled', () => {
    expect(isTransitional(host({ status: 'running', node_id: null }))).toBe(true);
    expect(isTransitional(host({ status: 'running', node_id: 'n1' }))).toBe(false);
    expect(isTransitional(host({ status: 'stopped' }))).toBe(false);
    expect(isTransitional(host({ status: 'failed' }))).toBe(false);
  });
  it('is false for no hosts', () => {
    expect(anyTransitional(null)).toBe(false);
    expect(anyTransitional([])).toBe(false);
  });
  it('says running only once joined', () => {
    expect(hostStatusWords(host({ status: 'running' }), false)).toMatch(/waiting/);
    expect(hostStatusWords(host({ status: 'running' }), true)).toBe('Running');
  });
});

describe('mergeHosts', () => {
  it('merges a host into the row of its node', () => {
    const out = mergeHosts([row('a'), row('n1')], [host({ node_id: 'n1' })]);
    expect(out.map((r) => r.key)).toEqual(['a', 'n1']);
    expect(out[1].cloud?.id).toBe('h1');
    expect(out[0].cloud).toBeUndefined();
    expect(out.some((r) => r.pending)).toBe(false);
  });
  it('shows a host with no node yet as a pending row on top, newest first', () => {
    const out = mergeHosts(
      [row('a')],
      [
        host({ id: 'old', name: 'old', status: 'booting', created_at: '2026-12-01T09:00:00Z' }),
        host({ id: 'new', name: 'new', status: 'provisioning', created_at: '2026-12-01T11:00:00Z' }),
      ],
    );
    expect(out.map((r) => r.key)).toEqual(['cloud:new', 'cloud:old', 'a']);
    expect(out[0]).toMatchObject({ pending: true, name: 'new', up: null, managed: false });
  });
  it('keeps a host as pending when its node id is not among the rows yet', () => {
    const out = mergeHosts([row('a')], [host({ node_id: 'ghost' })]);
    expect(out[0].pending).toBe(true);
    expect(out).toHaveLength(2);
  });
  it('leaves stopped hosts out and keeps failed ones with their error', () => {
    const out = mergeHosts(
      [],
      [host({ id: 's', status: 'stopped' }), host({ id: 'f', status: 'failed', error: 'no capacity' })],
    );
    expect(out.map((r) => r.key)).toEqual(['cloud:f']);
    expect(out[0].cloud?.error).toBe('no capacity');
  });
  it('does not change the rows it was given', () => {
    const rows = [row('n1')];
    mergeHosts(rows, [host({ node_id: 'n1' })]);
    expect(rows[0].cloud).toBeUndefined();
  });
});

describe('describeCloudError', () => {
  it('names the limit on 409 and keeps the backend message', () => {
    const e = describeCloudError(new ApiError(409, 'host_limit', 'at most 2 live hosts'));
    expect(e).toEqual({ title: 'Host limit reached', detail: 'at most 2 live hosts' });
  });
  it('names an unavailable provider on 503', () => {
    expect(describeCloudError(new ApiError(503, 'x', 'zettabyte API down')).title).toMatch(/not available/);
  });
});

describe('preloadWords', () => {
  const m = { bucket: '1338', name: 'qwen3-8b', version: 'v1' };
  it('reads a model alone or wrapped as the request sends it', () => {
    expect(preloadWords([m])).toBe('qwen3-8b v1');
    expect(preloadWords([{ model: m }])).toBe('qwen3-8b v1');
  });
  it('says None for no models', () => {
    expect(preloadWords(null)).toBe('None');
    expect(preloadWords([])).toBe('None');
  });
});
