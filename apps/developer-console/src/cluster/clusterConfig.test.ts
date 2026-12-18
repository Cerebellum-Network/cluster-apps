import { describe, expect, it } from 'vitest';

import { clusterNameFrom } from './clusterConfig';

describe('clusterNameFrom', () => {
  it('takes the deployment’s name over the build’s', () => {
    expect(clusterNameFrom('Dragon 2 (TESTNET)', 'Dragon 1')).toBe('Dragon 2 (TESTNET)');
    expect(clusterNameFrom(undefined, 'Dragon 1')).toBe('Dragon 1');
    expect(clusterNameFrom('  ', ' Dragon 1 ')).toBe('Dragon 1');
  });

  it('names no cluster when neither is set: no built-in default', () => {
    expect(clusterNameFrom(undefined, undefined)).toBe('');
    expect(clusterNameFrom('', '')).toBe('');
    expect(clusterNameFrom(42, undefined)).toBe('');
  });
});
