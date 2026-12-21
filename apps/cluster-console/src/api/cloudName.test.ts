import { describe, expect, it } from 'vitest';

import { cloudName } from './cloudName';

describe('cloudName', () => {
  it('drops the provider prefix', () => {
    expect(cloudName('Cere · Verda')).toBe('Verda');
    expect(cloudName('Cere · RunPod')).toBe('RunPod');
  });

  it('leaves a name without a prefix alone', () => {
    expect(cloudName('Nebius')).toBe('Nebius');
    expect(cloudName('Cere · ')).toBe('Cere · ');
  });
});
