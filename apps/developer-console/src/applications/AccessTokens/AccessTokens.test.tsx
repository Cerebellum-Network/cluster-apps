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
    createS3Credential: async () => ({ accessKeyId: 'AKID', secretAccessKey: 'shh' }),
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

const DEV = 'https://api.compute.dev.ddcdragon.com';
const TEST = 'https://agent-gateway.compute.test.ddcdragon.com';
const gateway = vi.hoisted(() => ({ url: '' }));
vi.mock('../../compute/computeConfig', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../compute/computeConfig')>();
  return {
    ...real,
    computeConfig: {
      ...real.computeConfig,
      get gatewayUrl() {
        return gateway.url;
      },
    },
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
    // A console of another network than the CLI's default.
    gateway.url = TEST;
  });

  it('offers an S3 credential for any S3 client, with nothing about agents', async () => {
    for (const url of ['/access-tokens', '/access-tokens?experimental=other']) {
      const { host, close } = open(url);
      expect(headings(host)).toEqual(['On your own computer', 'A token for CI', 'S3 credential']);
      await createCredential(host);
      expect(host.textContent).toContain('export AWS_ACCESS_KEY_ID=AKID\n');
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
    close();
  });

  it('signs the CLI in to this console’s gateway, with a browser and without', () => {
    const { host, close } = open();
    expect(host.textContent).toContain(`cere login --api-url ${TEST}`);
    expect(host.textContent).toContain(`cere login --no-browser --api-url ${TEST}`);
    expect(host.textContent).toContain(`cere login --token-stdin --api-url ${TEST}`);
    close();
  });

  it('prints plain sign-ins on the gateway the CLI takes by default, for CI too', () => {
    gateway.url = DEV;
    const { host, close } = open();
    expect(host.textContent).toContain('printenv CERE_TOKEN | cere login --token-stdin');
    expect(host.textContent).not.toContain('--api-url');
    close();
  });
});
