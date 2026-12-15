import { describe, expect, it } from 'vitest';

import { ApiError } from '../api/client';
import type { CloudHost, CloudOffer } from '~/api/cloud';

import {
  accountLine,
  anyTransitional,
  canExtendBy,
  describeCloudError,
  hostErrorLines,
  keepFailedProviders,
  offersUnavailable,
  estimateCost,
  formatTimeLeft,
  hasAction,
  hostAddress,
  hostStatusWords,
  initialTtl,
  isTransitional,
  defaultOffer,
  isRentable,
  sizeWords,
  startWords,
  unavailableWords,
  volumeAllows,
  weightsNote,
  minutesWords,
  statusChip,
  rateChip,
  gpuLine,
  showSpotTag,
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
  stopped_at: null,
  ran_minutes: 0,
  total_cost: 0,
  volume_id: 'vol-1',
  key_released: false,
  ...o,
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
  it('says Up only once joined, Booting until then', () => {
    expect(hostStatusWords(host({ status: 'running' }), false)).toBe('Booting');
    expect(hostStatusWords(host({ status: 'running' }), true)).toBe('Up');
    expect(hostStatusWords(host({ status: 'stopped' }), false)).toBe('Stopped');
    expect(hostStatusWords(host({ status: 'failed' }), false)).toBe('Failed');
  });
});

describe('describeCloudError', () => {
  it('names the limit on 409 and keeps the backend message', () => {
    const e = describeCloudError(new ApiError(409, 'host_limit', 'at most 2 live hosts'));
    expect(e.title).toBe('Host limit reached');
    expect(e.detail).toMatch(/at most 2 live hosts$/);
  });
  it('names an unavailable provider on 503', () => {
    expect(describeCloudError(new ApiError(503, 'x', 'zettabyte API down')).title).toMatch(/not available/);
  });
});

describe('describeCloudError by code', () => {
  it('words each code the backend sends', () => {
    expect(describeCloudError(new ApiError(409, 'host_limit', 'at most 2')).title).toBe('Host limit reached');
    expect(describeCloudError(new ApiError(409, 'no_free_key', 'pool empty')).title).toBe('No node key is free');
    expect(describeCloudError(new ApiError(409, 'ttl_at_max', 'x')).title).toMatch(/longest run time/);
    expect(describeCloudError(new ApiError(400, 'offer_not_allowed', 'x')).title).toMatch(/not allowed/);
    expect(describeCloudError(new ApiError(502, 'provider_error', 'zb 500')).title).toMatch(/provider returned/);
  });
  it('keeps the backend message in the detail', () => {
    expect(describeCloudError(new ApiError(409, 'no_free_key', 'pool empty')).detail).toMatch(/pool empty$/);
    expect(describeCloudError(new ApiError(502, 'provider_error', 'zb 500')).detail).toBe('zb 500');
  });
  it('falls back to the status for an unknown code', () => {
    expect(describeCloudError(new ApiError(503, 'weird', 'down')).title).toMatch(/not available/);
  });
});

describe('keepFailedProviders', () => {
  const zb = host({ id: 'a', provider: 'zettabyte' });
  const vast = host({ id: 'b', provider: 'vast' });
  it('keeps the earlier hosts of a provider whose list failed', () => {
    expect(keepFailedProviders([zb, vast], [vast], { zettabyte: 'timeout' })).toEqual([vast, zb]);
  });
  it('drops a host of a provider that answered (it is gone)', () => {
    expect(keepFailedProviders([zb, vast], [vast], undefined)).toEqual([vast]);
    expect(keepFailedProviders([zb, vast], [vast], { other: 'x' })).toEqual([vast]);
  });
  it('does not duplicate a host the new list has', () => {
    expect(keepFailedProviders([zb], [zb], { zettabyte: 'partial' })).toEqual([zb]);
  });
});

describe('provider read errors', () => {
  const providers = [{ id: 'zettabyte', name: 'Zettabyte', offers: [] }];
  it('words the host list warning with the provider name', () => {
    expect(hostErrorLines({ zettabyte: 'HTTP 500', vast: 'timeout' }, providers)).toEqual([
      'Couldn’t read hosts from vast: timeout',
      'Couldn’t read hosts from Zettabyte: HTTP 500',
    ]);
    expect(hostErrorLines(undefined, providers)).toEqual([]);
  });
  it('words the offers note only when the provider has an error', () => {
    expect(offersUnavailable({ error: 'HTTP 502' })).toBe('Offers unavailable: HTTP 502');
    expect(offersUnavailable({})).toBeNull();
    expect(offersUnavailable(undefined)).toBeNull();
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

describe('the status chip', () => {
  const now = Date.parse('2026-12-01T11:09:00Z');
  it('says time to auto-stop and cost while the host runs, warning under 10 minutes', () => {
    const run = host({ status: 'running', cost_so_far: 2.14 });
    expect(statusChip(run, now)).toEqual({ text: '51 min · $2.14', warn: false, clock: true });
    expect(statusChip(run, Date.parse('2026-12-01T11:51:00Z'))).toMatchObject({ text: '9 min · $2.14', warn: true });
    expect(statusChip(run, Date.parse('2026-12-01T11:50:00Z'))?.warn).toBe(false);
  });
  it('says what a stopped host ran and cost, all runs together', () => {
    expect(statusChip(host({ status: 'stopped', ran_minutes: 65, total_cost: 15.42, expires_at: null }), now)).toEqual({
      text: 'Ran 1 h 05 · $15.42',
      warn: false,
      clock: false,
    });
  });
  it('has no chip while stopping or failed', () => {
    expect(statusChip(host({ status: 'stopping' }), now)).toBeNull();
    expect(statusChip(host({ status: 'failed' }), now)).toBeNull();
  });
  it('words minutes', () => {
    expect(minutesWords(0)).toBe('0 min');
    expect(minutesWords(59.6)).toBe('1 h 00');
    expect(minutesWords(125)).toBe('2 h 05');
  });
});

describe('what a host can do', () => {
  it('is exactly what the operator lists', () => {
    const h = host({ actions: ['extend', 'stop'] });
    expect(hasAction(h, 'extend')).toBe(true);
    expect(hasAction(h, 'stop')).toBe(true);
    expect(hasAction(h, 'start')).toBe(false);
    expect(hasAction(h, 'remove')).toBe(false);
  });
  it('is nothing from an older operator that lists none, whatever the status', () => {
    for (const status of ['provisioning', 'booting', 'running', 'stopping', 'stopped', 'failed'] as const) {
      for (const a of ['extend', 'stop', 'start', 'remove'] as const) {
        expect(hasAction(host({ status, actions: undefined }), a)).toBe(false);
      }
    }
  });
});

describe('the rate chip', () => {
  it('is the rate only, never a tier read from the offer id', () => {
    expect(rateChip({ price_per_hour: 14.23 })).toBe('$14.23/h');
  });
});

describe('unknown price and offer lines', () => {
  it('never shows $0.00/h for an unknown rate', () => {
    expect(rateChip({ price_per_hour: 0 })).toBe('—');
  });
  it('omits unknown GPU count and VRAM, and VRAM is the total', () => {
    expect(gpuLine({ gpu: 'H200', gpu_count: 8, vram_gb: 1128 })).toBe('8 × H200 · 1128 GB VRAM');
    expect(gpuLine({ gpu: 'H200', gpu_count: 4, vram_gb: 0 })).toBe('4 × H200');
    expect(gpuLine({ gpu: '', gpu_count: 0, vram_gb: 0 })).toBeNull();
  });
  it('tags spot only when the label does not say it', () => {
    expect(showSpotTag({ spot: true, label: '8 × H200' })).toBe(true);
    expect(showSpotTag({ spot: true, label: '8 × H200 (Spot)' })).toBe(false);
    expect(showSpotTag({ spot: false, label: 'x' })).toBe(false);
  });
});

describe('hostAddress', () => {
  it('reads the IP from the endpoint, or says it is being assigned, or nothing once stopped', () => {
    expect(hostAddress({ endpoint: 'http://198.51.100.40:8000', status: 'running' })).toBe('198.51.100.40');
    expect(hostAddress({ endpoint: null, status: 'booting' })).toBe('Assigning address');
    expect(hostAddress({ endpoint: null, status: 'stopped' })).toBeNull();
  });
});

describe('the new error codes', () => {
  it('words no_capacity with the provider message', () => {
    const e = describeCloudError(new ApiError(409, 'no_capacity', 'Verda has no 4 × H200 spot capacity'));
    expect(e.title).toBe('No capacity right now');
    expect(e.detail).toMatch(/Verda has no 4 × H200 spot capacity$/);
  });
  it('words each state error', () => {
    const t = (status: number, code: string) => describeCloudError(new ApiError(status, code, 'm')).title;
    expect(t(409, 'host_stopped')).toMatch(/stopped/);
    expect(t(409, 'host_not_stopped')).toMatch(/not stopped/);
    expect(t(409, 'host_not_removable')).toMatch(/cannot be removed/);
    expect(t(409, 'not_supported')).toMatch(/does not support/);
    expect(t(409, 'key_released')).toMatch(/node key/);
    expect(t(409, 'key_in_use')).toMatch(/node key/);
    expect(t(500, 'state_write_failed')).toMatch(/save/);
  });
});

describe('canExtendBy', () => {
  it('allows what stays within the cap, and anything with no cap', () => {
    const left = 90 * 60_000;
    expect(canExtendBy(30, left, 240)).toBe(true);
    expect(canExtendBy(120, left, 240)).toBe(true);
    expect(canExtendBy(180, left, 240)).toBe(false);
    expect(canExtendBy(120, left, 200)).toBe(false);
    expect(canExtendBy(120, left, undefined)).toBe(true);
  });
});

describe('accountLine', () => {
  it('words the balance at the offer price and the quota', () => {
    expect(accountLine({ account: { balance_usd: 286 } }, 14.23)).toBe('Balance $286 · ≈ 20 h at this price');
    expect(accountLine({ account: { balance_usd: 286 } }, null)).toBe('Balance $286');
    expect(accountLine({ account: { quota_gpus: 8, gpus_in_use: 0 } }, 3)).toBe('GPU quota 8 · 0 in use');
    expect(accountLine({ account: { quota_gpus: 8 } }, 3)).toBe('GPU quota 8');
  });
  it('is null with no account or an empty one', () => {
    expect(accountLine({}, 3)).toBeNull();
    expect(accountLine({ account: {} }, 3)).toBeNull();
    expect(accountLine(undefined, 3)).toBeNull();
  });
});

describe('defaultOffer', () => {
  const o = (id: string, available?: boolean) =>
    ({
      id,
      label: id,
      gpu: 'H100',
      gpu_count: 1,
      vram_gb: 80,
      region: 'r',
      price_per_hour: 1,
      available,
    }) as CloudOffer;
  it('begins with the first offer that has capacity, whatever its id', () => {
    expect(defaultOffer({ offers: [o('a', false), o('b:spot'), o('c')] })?.id).toBe('b:spot');
  });
  it('has none when no offer has capacity', () => {
    expect(defaultOffer({ offers: [o('a', false)] })).toBeNull();
    expect(defaultOffer(undefined)).toBeNull();
  });
});

describe('offer availability and weights words', () => {
  it('says why an offer cannot be rented, capitalised, and nothing for a rentable one', () => {
    expect(unavailableWords({ available: false, unavailable_reason: 'weights volume in use' })).toBe(
      'Weights volume in use',
    );
    expect(unavailableWords({ available: false })).toBe('Not available right now');
    expect(unavailableWords({ available: true })).toBeNull();
  });
  it('treats a missing flag (older operator) as rentable and skips an unavailable default', () => {
    expect(isRentable({} as CloudOffer)).toBe(true);
    expect(isRentable({ available: false })).toBe(false);
  });
  it('words the start by weights.start, and says nothing without it', () => {
    expect(startWords({ start: 'warm' })).toBe('Warm start');
    expect(startWords({ start: 'cold' })).toBe('Cold start');
    expect(startWords({ start: 'unknown' })).toBe('Start time unknown');
    expect(startWords(undefined)).toBeNull();
  });
  it('names the models on the volume, or that the weights download', () => {
    const m = { bucket: '1', name: 'gemma4', version: 'v1' };
    expect(weightsNote({ volume: true, models: [m], start: 'warm' })).toBe('On its weights volume: gemma4.');
    expect(weightsNote({ volume: true, models: [], start: 'unknown' })).toMatch(/no known models/);
    expect(weightsNote({ volume: false, models: [], start: 'cold' })).toMatch(/download at start/);
    expect(weightsNote(undefined)).toBeNull();
  });
});

describe('volumes', () => {
  it('allows exactly the listed actions; none from an older operator', () => {
    expect(volumeAllows({ actions: ['grow'] }, 'grow')).toBe(true);
    expect(volumeAllows({ actions: ['grow'] }, 'delete')).toBe(false);
    expect(volumeAllows({}, 'grow')).toBe(false);
  });
  it('shows size, with how much is used only when the cloud says', () => {
    expect(sizeWords({ size_gb: 500 })).toBe('500 GB');
    expect(sizeWords({ size_gb: 1500, used_gb: 120 })).toBe('120 GB of 1.5 TB used');
  });
  it('words the volume refusals by code', () => {
    expect(describeCloudError(new ApiError(409, 'volume_attached', 'attached to h1')).title).toMatch(
      /attached to a host/,
    );
    expect(describeCloudError(new ApiError(409, 'volume_held', 'held')).title).toMatch(/in use/);
  });
});
