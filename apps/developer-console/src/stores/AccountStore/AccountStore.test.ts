// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionInput } from './types';

// The gateway's /auth/status is a signed request; count who asks it.
const isGatewayAuthorized = vi.fn(async () => true);
// Listing the buckets: with a lapsed credential on a keyless wallet it fails with SigningNeededError.
const listBuckets = vi.fn(async (): Promise<string[]> => []);
const connect = vi.fn(async () => {});

vi.mock('~/storage/ddc/bucketStorage', async (importOriginal) => {
  const m = await importOriginal<typeof import('~/storage/ddc/bucketStorage')>();
  return {
    ...m,
    createBucketStorage: () => ({
      isGatewayAuthorized,
      listBuckets,
      connect,
      getBucketAcl: async () => 'private',
      resetCredentials: () => {},
    }),
  };
});
vi.mock('~/storage/ddc/chainClient', () => ({
  createChainClient: () => ({ getDeposit: async () => 0n, getBalance: async () => 0n }),
}));
vi.mock('~/storage/ddc/gatewayClient', () => ({ createGatewayClient: () => ({}) }));

const { AccountStore } = await import('./AccountStore');
const { SigningNeededError } = await import('~/storage/ddc/bucketStorage');

const session = (over: Partial<SessionInput>): SessionInput => ({
  state: 'connected',
  account: 'ab',
  address: '5Ab',
  email: null,
  getSigner: () => {
    throw new Error('no keys');
  },
  ...over,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localStorage.clear();
  isGatewayAuthorized.mockClear();
  listBuckets.mockReset();
  listBuckets.mockImplementation(async () => []);
  connect.mockClear();
});

describe('AccountStore boot after a page reload', () => {
  it('does not sign the gateway status request while the wallet is keyless', async () => {
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    await settle();
    expect(isGatewayAuthorized).not.toHaveBeenCalled();
  });

  it('shows the gateway authorized from an earlier visit without asking', async () => {
    const first = new AccountStore();
    first.setSession(session({ hasKeys: true }));
    await settle();
    expect(first.gatewayAuthorized).toBe(true);

    isGatewayAuthorized.mockClear();
    const reloaded = new AccountStore();
    reloaded.setSession(session({ hasKeys: false }));
    await settle();
    expect(reloaded.gatewayAuthorized).toBe(true);
    expect(isGatewayAuthorized).not.toHaveBeenCalled();
  });

  it('asks once the wallet turns warm', async () => {
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    store.setSession(session({ hasKeys: true }));
    await settle();
    expect(isGatewayAuthorized).toHaveBeenCalledTimes(1);
    expect(store.gatewayAuthorized).toBe(true);
  });
});

describe('AccountStore buckets when the gateway credential lapsed and the wallet is keyless', () => {
  it('shows the buckets as last read here and waits for Continue, without signing', async () => {
    listBuckets.mockImplementation(async () => ['b1', 'b2']);
    const first = new AccountStore();
    first.setSession(session({ hasKeys: true }));
    await settle();
    expect(first.buckets?.map((b) => b.name)).toEqual(['b1', 'b2']);

    listBuckets.mockImplementation(async () => {
      throw new SigningNeededError();
    });
    const reloaded = new AccountStore();
    reloaded.setSession(session({ hasKeys: false }));
    await settle();
    expect(reloaded.storageNeedsSigning).toBe(true);
    expect(reloaded.buckets?.map((b) => b.name)).toEqual(['b1', 'b2']);
    expect(reloaded.bucketsError).toBeNull();

    // Continue: the credential comes from the click, then the list is read again.
    listBuckets.mockImplementation(async () => ['b1', 'b2', 'b3']);
    await reloaded.connectStorage();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(reloaded.storageNeedsSigning).toBe(false);
    expect(reloaded.buckets?.map((b) => b.name)).toEqual(['b1', 'b2', 'b3']);
  });

  it('says why, not "no buckets", when nothing was read here before', async () => {
    listBuckets.mockImplementation(async () => {
      throw new SigningNeededError();
    });
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    await settle();
    expect(store.storageNeedsSigning).toBe(true);
    expect(store.bucketsError).toMatch(/passkey/);
  });
});
