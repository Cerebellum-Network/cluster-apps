// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CefSigner } from '@cef-ai/wallet';

// Registering a credential is what signs: count it.
const registerGatewayCredential = vi.fn(async () => ({
  accessKeyId: 'AK',
  secretAccessKey: 'SK',
  region: 'r',
  expiresAt: Date.now() + 30 * 24 * 3600 * 1000,
}));
vi.mock('./gatewayCredential', () => ({
  registerGatewayCredential,
  fetchGatewayProxyRegistered: vi.fn(),
  ensureWalletFundedForProxy: vi.fn(),
  revokeGatewayCredential: vi.fn(),
}));
vi.mock('./gatewayClient', () => ({
  createGatewayClient: () => ({
    listBuckets: async () => ['b1'],
    putObject: async () => {},
    listObjects: async () => [],
  }),
}));

const { clearGatewayCredentials, createBucketStorage, isSigningNeeded } = await import('./bucketStorage');

const signer = { publicKey: new Uint8Array(32).fill(0xab) } as unknown as CefSigner;
const storage = (hasKeys: boolean) =>
  createBucketStorage(
    () => signer,
    () => hasKeys,
  );

beforeEach(() => {
  localStorage.clear();
  registerGatewayCredential.mockClear();
});

describe('gateway credential while the wallet holds no keys (after a reload)', () => {
  it('a read does not sign: it fails with SigningNeededError', async () => {
    const e = await storage(false)
      .listBuckets()
      .catch((err: unknown) => err);
    expect(isSigningNeeded(e)).toBe(true);
    expect(registerGatewayCredential).not.toHaveBeenCalled();
  });

  it('Continue (connect) registers from the click, and reads then need no signature', async () => {
    const s = storage(false);
    await s.connect();
    expect(registerGatewayCredential).toHaveBeenCalledTimes(1);
    expect(s.hasFreshCredential()).toBe(true);
    expect(await s.listBuckets()).toEqual(['b1']);
    expect(registerGatewayCredential).toHaveBeenCalledTimes(1);
  });

  it('a credential from an earlier visit serves reads without asking', async () => {
    await storage(true).connect();
    registerGatewayCredential.mockClear();
    expect(await storage(false).listBuckets()).toEqual(['b1']);
    expect(registerGatewayCredential).not.toHaveBeenCalled();
  });

  it('a write comes from a click, so it may register', async () => {
    await storage(false).uploadObject({ bucketName: 'b1', key: 'k', body: new Blob(['x']) });
    expect(registerGatewayCredential).toHaveBeenCalledTimes(1);
  });

  it('a warm wallet registers on a read, as before', async () => {
    expect(await storage(true).listBuckets()).toEqual(['b1']);
    expect(registerGatewayCredential).toHaveBeenCalledTimes(1);
  });

  it('sign-out clears the persisted credential', async () => {
    await storage(true).connect();
    clearGatewayCredentials();
    expect(Object.keys(localStorage).filter((k) => k.startsWith('dc:gwCred:'))).toEqual([]);
  });
});
