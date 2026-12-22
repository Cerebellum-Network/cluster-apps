import { describe, expect, it } from 'vitest';

import {
  clusterDomainFrom,
  domainOfService,
  hostOf,
  inferenceApiUrl,
  inferenceDomainOf,
  inferenceUrl,
  normalizeDomain,
  profileSlug,
  serviceUrl,
  shownServiceUrl,
} from './clusterDomain';

describe('normalizeDomain', () => {
  it('reads a domain the way cere login --url does', () => {
    expect(normalizeDomain('test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain(' https://Test.Dragon-2.xyz/ ')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain('https://developer.test.dragon-2.xyz/billing')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain('api.compute.dev.ddcdragon.com')).toBe('compute.dev.ddcdragon.com');
    expect(normalizeDomain('https://s3.test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
    expect(normalizeDomain('compute.test.ddcdragon.com.')).toBe('compute.test.ddcdragon.com');
    // The docs are one site for the network: docs. is no service label, so a docs. host is kept whole.
    expect(normalizeDomain('https://docs.test.dragon-2.xyz/')).toBe('docs.test.dragon-2.xyz');
  });

  it('is empty for anything that is not a domain', () => {
    for (const v of ['', '  ', 'localhost', 'localhost:5173', 'api.xyz', 'not a domain', undefined, null, 42]) {
      expect(normalizeDomain(v)).toBe('');
    }
  });

  it('is empty for an IP address, with or without a service label, so no api.<IP> is ever built', () => {
    for (const v of [
      '127.0.0.1',
      'https://127.0.0.1:5173/',
      'api.127.0.0.1',
      'developer.10.0.0.7',
      '[::1]',
      'a.b.123',
    ]) {
      expect(normalizeDomain(v)).toBe('');
    }
    expect(normalizeDomain('127.0.0.1.nip.io')).toBe('127.0.0.1.nip.io');
  });
});

describe('domainOfService', () => {
  it('drops the service label of a contract host', () => {
    expect(domainOfService('https://api.test.dragon-2.xyz/inference')).toBe('test.dragon-2.xyz');
    expect(domainOfService('https://s3.compute.test.ddcdragon.com/')).toBe('compute.test.ddcdragon.com');
    expect(domainOfService('developer.test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
  });

  it('reads the domain from the older hosts a deployed config.js may still set', () => {
    expect(domainOfService('https://inference-gateway.test.dragon-2.xyz')).toBe('test.dragon-2.xyz');
    expect(domainOfService('https://ddc-s3-gateway.compute.test.ddcdragon.com/')).toBe('compute.test.ddcdragon.com');
    expect(domainOfService('https://agent-gateway.compute.dev.ddcdragon.com')).toBe('compute.dev.ddcdragon.com');
  });

  it('names no domain for a host that is not a service of the contract', () => {
    expect(domainOfService('https://inference.example.com')).toBe('');
    expect(domainOfService('https://docs.compute.dev.ddcdragon.com/?cluster=test.dragon-2.xyz')).toBe('');
    expect(domainOfService('https://storage.test.dragon-2.xyz')).toBe('');
    expect(domainOfService('http://localhost:8083')).toBe('');
    expect(domainOfService('https://api.127.0.0.1:8080/inference')).toBe('');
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
    expect(clusterDomainFrom({ host: 'localhost:5173', serviceUrls: ['http://localhost:8083'] })).toBe('');
    expect(clusterDomainFrom({ configured: '127.0.0.1', host: '127.0.0.1:5173' })).toBe('');
    expect(clusterDomainFrom({ host: 'developer.127.0.0.1' })).toBe('');
    expect(clusterDomainFrom({ host: 'localhost', serviceUrls: ['https://docs.compute.dev.ddcdragon.com'] })).toBe('');
    expect(clusterDomainFrom({ host: 'console.example.com', serviceUrls: ['https://inference.example.com'] })).toBe('');
    expect(clusterDomainFrom({})).toBe('');
  });
});

describe('hostOf', () => {
  it('is the hostname a snippet names: no scheme, port, path or trailing dot', () => {
    expect(hostOf('https://api.test.dragon-2.xyz/inference')).toBe('api.test.dragon-2.xyz');
    expect(hostOf('http://localhost:8083/')).toBe('localhost');
    expect(hostOf('API.Test.Dragon-2.xyz.:443')).toBe('api.test.dragon-2.xyz');
    expect(hostOf('not a url/x')).toBe('');
    expect(hostOf('')).toBe('');
  });
});

describe('serviceUrl', () => {
  it('is the service’s subdomain, and nothing without a domain', () => {
    expect(serviceUrl('test.dragon-2.xyz', 'developer')).toBe('https://developer.test.dragon-2.xyz');
    expect(serviceUrl('test.dragon-2.xyz', 'api')).toBe('https://api.test.dragon-2.xyz');
    expect(serviceUrl('compute.test.ddcdragon.com', 's3')).toBe('https://s3.compute.test.ddcdragon.com');
    expect(serviceUrl('', 'api')).toBe('');
  });
});

describe('shownServiceUrl', () => {
  it('is the service on the cluster’s domain, whatever host the console calls', () => {
    expect(shownServiceUrl('test.dragon-2.xyz', 's3', 'https://ddc-s3-gateway.test.dragon-2.xyz')).toBe(
      'https://s3.test.dragon-2.xyz',
    );
    expect(shownServiceUrl('test.dragon-2.xyz', 's3', 'https://storage.example.com')).toBe(
      'https://s3.test.dragon-2.xyz',
    );
  });

  it('else on the domain an older configured host names, never that host', () => {
    expect(shownServiceUrl('', 's3', 'https://ddc-s3-gateway.compute.dev.ddcdragon.com/')).toBe(
      'https://s3.compute.dev.ddcdragon.com',
    );
  });

  it('is a configured URL that names no domain as it is, and nothing without one', () => {
    expect(shownServiceUrl('', 's3', 'http://localhost:9000/')).toBe('http://localhost:9000');
    expect(shownServiceUrl('', 's3')).toBe('');
  });
});

describe('inferenceApiUrl', () => {
  it('is /inference on the cluster’s API host', () => {
    expect(inferenceApiUrl('test.dragon-2.xyz', 'https://inference-gateway.test.dragon-2.xyz')).toBe(
      'https://api.test.dragon-2.xyz/inference',
    );
    expect(inferenceApiUrl('', 'https://inference-gateway.compute.dev.ddcdragon.com')).toBe(
      'https://api.compute.dev.ddcdragon.com/inference',
    );
  });

  it('is the configured inference API on the cluster’s API host as it is', () => {
    expect(inferenceApiUrl('', 'https://api.test.dragon-2.xyz/inference/')).toBe(
      'https://api.test.dragon-2.xyz/inference',
    );
  });

  it('is a gateway that names no cluster as it is: it serves the same paths at its root', () => {
    expect(inferenceApiUrl('', 'http://localhost:8083/')).toBe('http://localhost:8083');
    expect(inferenceApiUrl('', '')).toBe('');
  });
});

describe('inferenceUrl', () => {
  const API = 'https://api.test.dragon-2.xyz/inference';

  it('puts each of the gateway’s APIs under the inference API', () => {
    expect(inferenceUrl(API, 'openai')).toBe('https://api.test.dragon-2.xyz/inference/openai/v1');
    expect(inferenceUrl(API, 'anthropic')).toBe('https://api.test.dragon-2.xyz/inference/anthropic');
    expect(inferenceUrl(API, 'openai', '/audio/transcriptions')).toBe(
      'https://api.test.dragon-2.xyz/inference/openai/v1/audio/transcriptions',
    );
    for (const endpoint of ['inference', 'models', 'limits', 'metrics']) {
      expect(inferenceUrl(`${API}/`, 'native', `/${endpoint}`)).toBe(
        `https://api.test.dragon-2.xyz/inference/api/v1/${endpoint}`,
      );
    }
  });

  it('never names the inference API’s /v1 itself', () => {
    for (const api of ['openai', 'anthropic', 'native'] as const) {
      expect(inferenceUrl(API, api)).not.toMatch(/\/inference\/v1\b/);
    }
  });

  it('is under a gateway’s root when it names no cluster, and nothing without an inference API', () => {
    expect(inferenceUrl('http://localhost:8083', 'anthropic')).toBe('http://localhost:8083/anthropic');
    expect(inferenceUrl('', 'openai')).toBe('');
  });
});

describe('inferenceDomainOf', () => {
  it('reads the cluster of a base URL on its inference API, in the current form', () => {
    expect(inferenceDomainOf('https://api.test.dragon-2.xyz/inference')).toBe('test.dragon-2.xyz');
    expect(inferenceDomainOf('https://api.test.dragon-2.xyz/inference/')).toBe('test.dragon-2.xyz');
    expect(inferenceDomainOf('https://api.test.dragon-2.xyz/inference/anthropic')).toBe('test.dragon-2.xyz');
    expect(inferenceDomainOf('https://api.compute.dev.ddcdragon.com/inference/openai/v1')).toBe(
      'compute.dev.ddcdragon.com',
    );
  });

  it('and in the older form a definition may still name', () => {
    expect(inferenceDomainOf('https://inference-gateway.compute.dev.ddcdragon.com/anthropic')).toBe(
      'compute.dev.ddcdragon.com',
    );
  });

  it('names no cluster for anything else', () => {
    for (const url of [
      'https://api.test.dragon-2.xyz', // the API, not its inference API
      'https://api.test.dragon-2.xyz/v1',
      'https://api.test.dragon-2.xyz/inferences',
      'https://api.anthropic.com',
      'https://inference-gateway.',
      'http://localhost:8083/inference',
      'not a url',
      '',
    ]) {
      expect(inferenceDomainOf(url)).toBe('');
    }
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
