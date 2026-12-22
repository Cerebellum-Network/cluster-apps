import { describe, expect, it } from 'vitest';

import { tokenSecretHosts } from './ComputeProvider';

describe('tokenSecretHosts', () => {
  it('sends the token to this cluster’s inference API host by default', () => {
    expect(tokenSecretHosts(undefined, 'https://api.test.dragon-2.xyz/inference')).toEqual(['api.test.dragon-2.xyz']);
    expect(tokenSecretHosts([], 'https://api.test.dragon-2.xyz/inference')).toEqual(['api.test.dragon-2.xyz']);
    expect(tokenSecretHosts(undefined, 'http://localhost:8083')).toEqual(['localhost']);
  });

  it('or to the model’s own host when one is given', () => {
    expect(
      tokenSecretHosts(['inference-gateway.test.dragon-2.xyz'], 'https://api.test.dragon-2.xyz/inference'),
    ).toEqual(['inference-gateway.test.dragon-2.xyz']);
  });

  it('refuses to store it unbound without an inference API', () => {
    expect(() => tokenSecretHosts(undefined, '')).toThrow('no inference API');
  });
});
