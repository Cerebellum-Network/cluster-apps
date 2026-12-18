import { afterEach, describe, expect, it, vi } from 'vitest';

import { cliApiUrl, cliLogin, cliLoginLegacy } from './cliLogin';

const D2 = { domain: 'test.dragon-2.xyz', name: 'Dragon 2 (TESTNET)' };
const D1_TEST = { domain: 'compute.test.ddcdragon.com', name: 'Dragon 1 (TESTNET)' };
const DEVNET = { domain: 'compute.dev.ddcdragon.com', name: 'Dragon 1 (DEVNET)' };

describe('cliLogin', () => {
  it('signs in to the cluster by its domain, as its own profile, made the default', () => {
    expect(cliLogin('', D2)).toBe('cere login --url test.dragon-2.xyz --profile dragon-2-testnet --default');
    expect(cliLogin('', D1_TEST)).toBe(
      'cere login --url compute.test.ddcdragon.com --profile dragon-1-testnet --default',
    );
    expect(cliLogin('', DEVNET)).toBe('cere login --url compute.dev.ddcdragon.com --profile dragon-1-devnet --default');
  });

  it('tells the two testnets apart, though both are on the testnet chain', () => {
    expect(cliLogin('', D2)).not.toBe(cliLogin('', D1_TEST));
  });

  it('puts the flags after the cluster', () => {
    expect(cliLogin('--no-browser', D2)).toBe(
      'cere login --url test.dragon-2.xyz --profile dragon-2-testnet --default --no-browser',
    );
    expect(cliLogin('--token-stdin', D2)).toBe(
      'cere login --url test.dragon-2.xyz --profile dragon-2-testnet --default --token-stdin',
    );
  });

  it('leaves the profile to the CLI (the domain) when the cluster has no name', () => {
    expect(cliLogin('', { domain: 'test.dragon-2.xyz', name: '' })).toBe(
      'cere login --url test.dragon-2.xyz --default',
    );
  });

  it('is plain where the console knows no domain', () => {
    expect(cliLogin('', { domain: '', name: 'Dragon 2 (TESTNET)' })).toBe('cere login');
    expect(cliLogin('--no-browser', { domain: '', name: '' })).toBe('cere login --no-browser');
  });
});

describe('cliLoginLegacy', () => {
  it('signs cere 0.1.x in to the cluster’s API, naming its console (0.1.x finds it only from agent-gateway.)', () => {
    expect(cliLoginLegacy('', D2)).toBe(
      'cere login --api-url https://api.test.dragon-2.xyz --console-url https://developer.test.dragon-2.xyz',
    );
    expect(cliLoginLegacy('--no-browser', D1_TEST)).toBe(
      'cere login --api-url https://api.compute.test.ddcdragon.com --console-url https://developer.compute.test.ddcdragon.com --no-browser',
    );
  });

  it('gives a token sign-in the API alone: it opens no console', () => {
    expect(cliLoginLegacy('--token-stdin', D2)).toBe(
      'cere login --api-url https://api.test.dragon-2.xyz --token-stdin',
    );
  });

  it('is nothing without a domain', () => {
    expect(cliLoginLegacy('', { domain: '', name: '' })).toBe('');
  });
});

describe('cliApiUrl', () => {
  it('is the cluster’s api. host, never the old agent-gateway name', () => {
    expect(cliApiUrl(D2)).toBe('https://api.test.dragon-2.xyz');
    expect(cliApiUrl(DEVNET)).toBe('https://api.compute.dev.ddcdragon.com');
    expect(cliApiUrl({ domain: '', name: '' })).toBe('');
  });
});

describe('the commands a console prints', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** Every install-and-sign-in block, as a console at `host` with this `/config.js` prints it. */
  async function printed(host: string, runtime: Record<string, unknown>) {
    vi.stubGlobal('window', { __RUNTIME_CONFIG__: runtime, location: { hostname: host } });
    // A test run sees no deployment: no build-time cluster either.
    vi.stubEnv('VITE_CLUSTER_DOMAIN', '');
    vi.stubEnv('VITE_INFERENCE_GATEWAY_URL', '');
    vi.stubEnv('VITE_DDC_S3_GATEWAY_URL', '');
    vi.stubEnv('VITE_COMPUTE_GATEWAY_URL', '');
    vi.stubEnv('VITE_DDC_CLUSTER_NAME', '');
    vi.resetModules();
    const quickstart = await import('~/applications/Sandboxes/components/quickstart');
    const guides = await import('~/applications/Home/guides');
    return [quickstart.QUICKSTART_CLI, quickstart.QUICKSTART_PYTHON_SETUP, guides.CLI_INSTALL].map(
      (block) => block.split('\n')[1],
    );
  }

  it('sign in to the cluster the console is served from, in the CLI tab, the Python tab and the agent guide', async () => {
    const lines = await printed('developer.test.dragon-2.xyz', { clusterName: 'Dragon 2 (TESTNET)' });
    expect(lines).toEqual(Array(3).fill('cere login --url test.dragon-2.xyz --profile dragon-2-testnet --default'));
  });

  it('take the domain config.js names over the host', async () => {
    const lines = await printed('localhost', { clusterDomain: 'compute.test.ddcdragon.com' });
    expect(lines).toEqual(Array(3).fill('cere login --url compute.test.ddcdragon.com --default'));
  });

  it('follow the configured services on a host outside the cluster', async () => {
    const lines = await printed('localhost', {
      inference: { gatewayUrl: 'https://inference-gateway.test.dragon-2.xyz' },
    });
    expect(lines).toEqual(Array(3).fill('cere login --url test.dragon-2.xyz --default'));
  });

  it('stay plain when nothing names the cluster', async () => {
    expect(await printed('localhost', {})).toEqual(Array(3).fill('cere login'));
  });
});
