import { describe, expect, it } from 'vitest';

import { clusterDomainFrom, domainOfService, normalizeDomain, profileSlug, serviceUrl } from './clusterDomain';

describe('normalizeDomain', () => {
  it('reads a domain the way cere login --url does', () => {
    expect(normalizeDomain('test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain(' https://Test.Dragon-2.xyz/ ')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain('https://developer.test.dragon-2.xyz/billing')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain('api.compute.dev.ddcdragon.com')).toBe('compute.dev.ddcdragon.com');
    expect(normalizeDomain('compute.test.ddcdragon.com.')).toBe('compute.test.ddcdragon.com');
  });

  it('is empty for anything that is not a domain', () => {
    for (const v of ['', '  ', 'localhost', 'localhost:5173', 'api.xyz', 'not a domain', undefined, null, 42]) {
      expect(normalizeDomain(v)).toBe('');
    }
  });
});

describe('domainOfService', () => {
  it('drops the service label of a contract host', () => {
    expect(domainOfService('https://inference-gateway.test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
    expect(domainOfService('https://ddc-s3-gateway.compute.test.ddcdragon.com/')).toBe('compute.test.ddcdragon.com');
    // The API's old name, as a deployed config.js may still set it, tells the domain too.
    expect(domainOfService('https://agent-gateway.compute.dev.ddcdragon.com')).toBe('compute.dev.ddcdragon.com');
    expect(domainOfService('developer.test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
  });

  it('names no domain for a host that is not a service of the contract', () => {
    expect(domainOfService('https://inference.example.com')).toBe('');
    expect(domainOfService('https://storage.test.dragon-2.xyz')).toBe('');
    expect(domainOfService('http://localhost:8083')).toBe('');
    expect(domainOfService(undefined)).toBe('');
  });
});

describe('clusterDomainFrom', () => {
  const urls = ['https://inference-gateway.compute.dev.ddcdragon.com'];

  it('takes the deployment’s clusterDomain first', () => {
    expect(clusterDomainFrom({ configured: 'test.dragon-2.xyz', host: 'developer.compute.test.ddcdragon.com' })).toBe(
      'test.dragon-2.xyz',
    );
  });

  it('else this console’s own host minus developer.', () => {
    expect(clusterDomainFrom({ host: 'developer.test.dragon-2.xyz', serviceUrls: urls })).toBe('test.dragon-2.xyz');
    expect(clusterDomainFrom({ configured: '', host: 'developer.compute.test.ddcdragon.com' })).toBe(
      'compute.test.ddcdragon.com',
    );
  });

  it('else the domain of the first configured service that follows the contract', () => {
    expect(clusterDomainFrom({ host: 'localhost', serviceUrls: [undefined, 'https://x.example.com', ...urls] })).toBe(
      'compute.dev.ddcdragon.com',
    );
  });

  it('is empty when nothing names one, rather than guessing a cluster', () => {
    expect(clusterDomainFrom({ host: 'localhost' })).toBe('');
    expect(clusterDomainFrom({ host: 'console.example.com', serviceUrls: ['https://inference.example.com'] })).toBe('');
    expect(clusterDomainFrom({})).toBe('');
  });
});

describe('serviceUrl', () => {
  it('is the service’s subdomain, and nothing without a domain', () => {
    expect(serviceUrl('test.dragon-2.xyz', 'docs')).toBe('https://docs.test.dragon-2.xyz');
    expect(serviceUrl('test.dragon-2.xyz', 'api')).toBe('https://api.test.dragon-2.xyz');
    expect(serviceUrl('', 'docs')).toBe('');
  });
});

describe('profileSlug', () => {
  it('makes the CLI profile of each cluster from its name', () => {
    expect(profileSlug('Dragon 2 (TESTNET)')).toBe('dragon-2-testnet');
    expect(profileSlug('Dragon 1 (TESTNET)')).toBe('dragon-1-testnet');
    expect(profileSlug('Dragon 1 (DEVNET)')).toBe('dragon-1-devnet');
    expect(profileSlug('Dragon 1')).toBe('dragon-1');
    expect(profileSlug('')).toBe('');
  });
});
