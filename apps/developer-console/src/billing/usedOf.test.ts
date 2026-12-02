import { describe, it, expect } from 'vitest';

import { usedOf } from './usedOf';
import { sandboxReadNote, type Part, type PricedSandboxes } from './useMonthUsage';
import type { InferenceUsage } from './usage';

const inference: Part<InferenceUsage & { from: string | null }> = {
  kind: 'ready',
  data: { models: [], gpuUnits: 3, usd: 1.25, from: null },
  at: 1,
};
const sandboxError: Part<PricedSandboxes> = { kind: 'error', message: sandboxReadNote('403 Forbidden') };

describe('usedOf', () => {
  it('sandbox error: Used still shows the inference dollars', () => {
    const u = usedOf(inference, sandboxError);
    expect(u.kind).toBe('ready');
    expect(u.kind === 'ready' && u.data.usd).toBe(1.25);
  });
  it('sandbox unavailable: inference dollars, sandboxes named', () => {
    const u = usedOf(inference, { kind: 'unavailable', message: 'x' });
    expect(u.kind === 'ready' && u.data.without).toEqual(['sandboxes']);
  });
  it('sums both when ready', () => {
    const sb = { kind: 'ready', data: { usd: 0.5 }, at: 2 } as unknown as Part<PricedSandboxes>;
    const u = usedOf(inference, sb);
    expect(u.kind === 'ready' && u.data.usd).toBe(1.75);
  });
  it('inference error still blanks; loading waits', () => {
    expect(usedOf({ kind: 'error', message: 'x' }, sandboxError).kind).toBe('error');
    expect(usedOf(inference, { kind: 'loading' }).kind).toBe('loading');
  });
  it('the sandbox note says no access for 401/403', () => {
    expect(sandboxReadNote('HTTP 401')).toContain('no access');
    expect(sandboxReadNote('boom')).not.toContain('no access');
  });
});
