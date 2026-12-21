import { describe, expect, it } from 'vitest';

import { ApiError } from '../api/client';
import { canRevert, describeError, elapsed, NOT_CONFIGURED, phaseOf, revertBody } from './task';
import { nodeFromSearch, inferenceNodeUrl, settingsUrl } from './location';

const lw = { device_ids: ['3', '0'], overrides: { maxConcurrency: 32 }, recorded_at: '2026-12-01T00:00:00Z' };

describe('phaseOf', () => {
  it('reads the task', () => {
    expect(phaseOf({ status: 'loading', rolled_back: false })).toBe('working');
    expect(phaseOf({ status: 'completed', rolled_back: false })).toBe('ready');
    expect(phaseOf({ status: 'failed', rolled_back: true })).toBe('rolled_back');
    expect(phaseOf({ status: 'failed', rolled_back: false })).toBe('failed');
  });
});

describe('revert', () => {
  it('rebuilds a reload from last working', () => {
    expect(revertBody(lw)).toEqual({ device_ids: [0, 3], overrides: { maxConcurrency: 32 } });
    expect(revertBody({ ...lw, overrides: null })).toEqual({ device_ids: [0, 3] });
    expect(revertBody(null)).toBeNull();
  });
  it('is offered only after a failure that was not rolled back', () => {
    expect(canRevert({ status: 'failed', rolled_back: false }, lw)).toBe(true);
    expect(canRevert({ status: 'failed', rolled_back: true }, lw)).toBe(false);
    expect(canRevert({ status: 'failed', rolled_back: false }, null)).toBe(false);
    expect(canRevert({ status: 'completed', rolled_back: false }, lw)).toBe(false);
  });
});

describe('elapsed', () => {
  const t = Date.parse('2026-12-01T10:00:00Z');
  it('formats and never goes negative', () => {
    expect(elapsed('2026-12-01T09:59:15Z', t)).toBe('45 s');
    expect(elapsed('2026-12-01T09:56:50Z', t)).toBe('3 min 10 s');
    expect(elapsed('2026-12-01T08:58:00Z', t)).toBe('1 h 2 min');
    expect(elapsed('2026-12-01T10:00:30Z', t)).toBe('0 s');
  });
});

describe('describeError', () => {
  it('maps the 409 codes', () => {
    expect(describeError(new ApiError(409, 'node_offline', 'x'), true).title).toBe('The node is offline');
    expect(describeError(new ApiError(409, 'model_busy', 'x'), true).title).toMatch(/loading or unloading/);
    expect(describeError(new ApiError(409, 'model_loaded', 'x'), true).title).toMatch(/already on this node/);
    expect(describeError(new ApiError(409, 'model_not_loaded', 'x'), true).title).toMatch(/not loaded/);
  });
  it('shows a 503 from a change as not configured, a read as the source not answering', () => {
    expect(describeError(new ApiError(503, 'source_unavailable', 'no key'), true)).toEqual({
      title: NOT_CONFIGURED,
      detail: 'no key',
    });
    expect(describeError(new ApiError(503, 'source_unavailable', 'down'), false).title).toMatch(/did not answer/);
  });
  it('passes the 400 message through', () => {
    expect(describeError(new ApiError(400, 'bad_request', 'GPU 9 does not exist'), true).detail).toBe(
      'GPU 9 does not exist',
    );
  });
});

describe('locations', () => {
  it('round-trips the node in the Inference url', () => {
    expect(
      nodeFromSearch(
        inferenceNodeUrl('zb h100:1').split('?')[1] ? '?' + inferenceNodeUrl('zb h100:1').split('?')[1] : '',
      ),
    ).toBe('zb h100:1');
    expect(nodeFromSearch('')).toBeNull();
  });
  it('builds the settings url', () => {
    expect(settingsUrl('n1', { bucket: '1338', name: 'glm-5.3', version: 'v2' })).toBe(
      '/inference/nodes/n1/models/1338/glm-5.3/v2',
    );
  });
});
