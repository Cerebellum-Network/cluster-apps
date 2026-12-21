// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AccessTokens from './AccessTokens';

vi.mock('../../hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks')>()),
  useAccount: () => ({
    buckets: [{ name: 'agents-4116' }],
    bucketsError: null,
    createS3Credential: async () => ({ accessKeyId: 'AKID', secretAccessKey: 'shh', region: 'us-west-1' }),
  }),
}));
vi.mock('../../inference/useInference', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../inference/useInference')>()),
  useOwnerBuckets: () => ({ buckets: [{ id: 4116 }], loading: false, error: null, ensureBucket: async () => '4116' }),
}));
vi.mock('../../compute/walletSigning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../compute/walletSigning')>()),
  useCanSign: () => true,
}));

const cluster = vi.hoisted(() => ({ domain: '', name: '' }));
vi.mock('../../cluster/clusterConfig', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../cluster/clusterConfig')>();
  return {
    ...real,
    clusterConfig: {
      ...real.clusterConfig,
      get domain() {
        return cluster.domain;
      },
      get clusterName() {
        return cluster.name;
      },
    },
  };
});
// The console's own gateway as a testnet's /config.js still sets it; the page must show the cluster's api. host instead.
const GATEWAY = vi.hoisted(() => 'https://agent-gateway.test.dragon-2.xyz');
vi.mock('../../compute/computeConfig', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../compute/computeConfig')>();
  return { ...real, computeConfig: { ...real.computeConfig, gatewayUrl: GATEWAY } };
});
vi.mock('../../storage/storageConfig', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../storage/storageConfig')>();
  return {
    ...real,
    storageConfig: { ...real.storageConfig, ddcS3GatewayUrl: 'https://ddc-s3-gateway.test.dragon-2.xyz' },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Clicks Create S3 credential and waits for the result. */
const createCredential = async (host: HTMLElement) => {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Create S3 credential')!;
  await act(async () => button.click());
};

/** The Access page as opened at `url`. */
const open = (url = '/access-tokens') => {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <AccessTokens />
      </MemoryRouter>,
    ),
  );
  return { host, close: () => act(() => root.unmount()) };
};
const headings = (host: HTMLElement) => [...host.querySelectorAll('h2')].map((h) => h.textContent);

describe('Access tokens', () => {
  beforeEach(() => {
    // The Dragon 2 testnet console.
    cluster.domain = 'test.dragon-2.xyz';
    cluster.name = 'Dragon 2 (TESTNET)';
  });

  it('offers an S3 credential for any S3 client, with nothing about agents', async () => {
    for (const url of ['/access-tokens', '/access-tokens?experimental=other']) {
      const { host, close } = open(url);
      expect(headings(host)).toEqual(['On your own computer', 'A token for CI', 'S3 credential']);
      await createCredential(host);
      expect(host.textContent).toContain('export AWS_ACCESS_KEY_ID=AKID\n');
      // The cluster's S3 API, s3.<domain> (not the older host its config.js sets), and the region the gateway gave
      // the credential, not devnet's.
      expect(host.textContent).toContain('export AWS_ENDPOINT_URL=https://s3.test.dragon-2.xyz\n');
      expect(host.textContent).not.toContain('ddc-s3-gateway');
      expect(host.textContent).toContain('export AWS_REGION=us-west-1\n');
      expect(host.textContent).not.toContain('eu-central-1');
      expect(host.textContent).not.toMatch(/agent definitions|cere agent|--s3-|Experimental/i);
      close();
    }
  });

  it('is worded for agent definitions at the link the docs give, labelled Experimental', async () => {
    const { host, close } = open('/access-tokens?experimental=agents');
    const section = [...host.querySelectorAll('h2')].find((h) => h.textContent === 'Agent definitions in your bucket');
    expect(section?.parentElement?.textContent).toBe('Agent definitions in your bucketExperimental');
    expect(headings(host)).not.toContain('S3 credential');
    await createCredential(host);
    expect(host.textContent).toContain('cere login --s3-access-key-id AKID --s3-bucket agents-4116');
    expect(host.textContent).toContain('--s3-endpoint https://s3.test.dragon-2.xyz --s3-secret-stdin');
    expect(host.textContent).not.toContain('ddc-s3-gateway');
    close();
  });

  it('signs the CLI in to this console’s cluster, with a browser and without, and in CI', () => {
    const { host, close } = open();
    const login = 'cere login --url test.dragon-2.xyz --profile dragon-2-testnet --default';
    expect(host.textContent).toContain(login);
    expect(host.textContent).toContain(`${login} --no-browser`);
    expect(host.textContent).toContain(`printenv CERE_TOKEN |\n  ${login} --token-stdin`);
    expect(host.textContent).toContain('CERE_API_URL=https://api.test.dragon-2.xyz');
    expect(host.textContent).not.toContain('agent-gateway');
    close();
  });

  it('gives the same sign-in for cere 0.1.x, on the cluster’s API', () => {
    const { host, close } = open();
    expect(host.textContent).toContain('needs cere 0.2.0 or later');
    expect(host.textContent).toContain(
      'cere login --api-url https://api.test.dragon-2.xyz --console-url https://developer.test.dragon-2.xyz',
    );
    close();
  });

  it('prints a plain sign-in, and no note, where the console knows no cluster', () => {
    cluster.domain = '';
    const { host, close } = open();
    expect(host.textContent).toContain('printenv CERE_TOKEN |\n  cere login --token-stdin');
    expect(host.textContent).not.toMatch(/--url|--api-url|0\.1\.x/);
    close();
  });
});
