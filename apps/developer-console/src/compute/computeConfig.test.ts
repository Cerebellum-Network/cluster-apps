import { describe, expect, it } from 'vitest';

import { computeGatewayUrl } from './computeConfig';

describe('computeGatewayUrl', () => {
  it('is the cluster’s gateway when nothing is configured', () => {
    expect(computeGatewayUrl('compute.dev.ddcdragon.com')).toBe('https://agent-gateway.compute.dev.ddcdragon.com');
    expect(computeGatewayUrl('test.dragon-2.xyz')).toBe('https://agent-gateway.test.dragon-2.xyz');
  });

  it('tells the two testnets apart', () => {
    expect(computeGatewayUrl('compute.test.ddcdragon.com')).toBe('https://agent-gateway.compute.test.ddcdragon.com');
  });

  it('has no gateway without a domain, instead of calling another cluster’s', () => {
    expect(computeGatewayUrl('')).toBe('');
  });

  it('takes the configured URL over the default, without a trailing slash', () => {
    expect(computeGatewayUrl('test.dragon-2.xyz', 'https://agent-gateway.compute.test.ddcdragon.com/')).toBe(
      'https://agent-gateway.compute.test.ddcdragon.com',
    );
    expect(computeGatewayUrl('', 'http://localhost:8083')).toBe('http://localhost:8083');
  });
});
