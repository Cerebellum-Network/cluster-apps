// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionInput } from './types';
import type { GatewayAuthStatus } from '~/storage/ddc/types';

// The gateway's /auth/status is a signed request; count who asks it.
const isGatewayAuthorized = vi.fn(async (): Promise<GatewayAuthStatus> => 'authorized');
// Listing the buckets: with a lapsed credential on a keyless wallet it fails with SigningNeededError.
const listBuckets = vi.fn(async (): Promise<string[]> => []);
const connect = vi.fn(async () => {});
const getBucketAcl = vi.fn(async (): Promise<string> => 'private');

vi.mock('~/storage/ddc/bucketStorage', async (importOriginal) => {
  const m = await importOriginal<typeof import('~/storage/ddc/bucketStorage')>();
  return {
    ...m,
    createBucketStorage: () => ({
      isGatewayAuthorized,
      listBuckets,
      connect,
      getBucketAcl,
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
const { readCachedBuckets } = await import('./bucketsCache');
const { knownGatewayAuthorized } = await import('./gatewayAuthorized');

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
  getBucketAcl.mockReset();
  getBucketAcl.mockImplementation(async () => 'private');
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

describe('AccountStore reads that finish after the wallet signed out', () => {
  const deferred = <T>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };

  it('does not mark the gateway authorized or remember it', async () => {
    const answer = deferred<GatewayAuthStatus>();
    isGatewayAuthorized.mockImplementationOnce(() => answer.promise);
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    store.setSession(session({ hasKeys: true }));
    store.setSession(null);
    answer.resolve('authorized');
    await settle();
    expect(store.gatewayAuthorized).toBe(false);
    expect(knownGatewayAuthorized('ab')).toBe(false);
  });

  it('does not write the bucket list or its cache', async () => {
    const names = deferred<string[]>();
    listBuckets.mockImplementationOnce(() => names.promise);
    const store = new AccountStore();
    store.setSession(session({ hasKeys: true }));
    store.setSession(null);
    names.resolve(['b1']);
    await settle();
    expect(store.buckets).toBeUndefined();
    expect(readCachedBuckets('ab')).toBeNull();
  });

  it('does not let the old account answer for the new one', async () => {
    const names = deferred<string[]>();
    listBuckets.mockImplementationOnce(() => names.promise);
    listBuckets.mockImplementation(async () => ['mine']);
    const store = new AccountStore();
    store.setSession(session({ hasKeys: true, account: 'ab' }));
    // A warm boot asks the gateway's proxy state before it lists: let ab's listing start.
    await settle();
    store.setSession(session({ hasKeys: true, account: 'cd' }));
    await settle();
    names.resolve(['theirs']);
    await settle();
    expect(store.buckets?.map((b) => b.name)).toEqual(['mine']);
    expect(readCachedBuckets('ab')).toBeNull();
  });
});

describe('AccountStore when a bucket ACL needs a signature', () => {
  it('waits for Continue instead of listing the bucket as private and caching that', async () => {
    listBuckets.mockImplementation(async () => ['b1']);
    getBucketAcl.mockImplementation(async () => {
      throw new SigningNeededError();
    });
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    await settle();
    expect(store.storageNeedsSigning).toBe(true);
    expect(readCachedBuckets('ab')).toBeNull();
  });

  it('still lists a bucket as private when its ACL read fails for another reason', async () => {
    listBuckets.mockImplementation(async () => ['b1']);
    getBucketAcl.mockImplementation(async () => {
      throw new Error('boom');
    });
    const store = new AccountStore();
    store.setSession(session({ hasKeys: true }));
    await settle();
    expect(store.buckets).toEqual([{ name: 'b1', isPublic: false }]);
  });
});

describe('AccountStore with the tri-state gateway status (proxy-backed credentials)', () => {
  it('does not list for a wallet with no proxy: an empty list, no error', async () => {
    isGatewayAuthorized.mockImplementationOnce(async () => 'unauthorized');
    const store = new AccountStore();
    store.setSession(session({ hasKeys: true }));
    await settle();
    expect(listBuckets).not.toHaveBeenCalled();
    expect(store.gatewayAuthStatus).toBe('unauthorized');
    expect(store.buckets).toEqual([]);
    expect(store.bucketsError).toBeNull();
  });

  it('keeps the list and says the listing failed when the gateway does not answer', async () => {
    isGatewayAuthorized.mockImplementationOnce(async () => 'unknown');
    const store = new AccountStore();
    store.setSession(session({ hasKeys: true }));
    await settle();
    expect(listBuckets).not.toHaveBeenCalled();
    expect(store.gatewayAuthStatus).toBe('unknown');
    expect(store.bucketsError).not.toBeNull();
    expect(knownGatewayAuthorized('ab')).toBe(false);
  });

  it('leaves the status unasked on a cold boot, so no "couldn\u2019t load" warning shows', async () => {
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    await settle();
    expect(store.gatewayAuthStatus).toBeUndefined();
  });

  it('Continue asks the proxy state first and does not register for a wallet with no proxy', async () => {
    listBuckets.mockImplementation(async () => {
      throw new SigningNeededError();
    });
    const store = new AccountStore();
    store.setSession(session({ hasKeys: false }));
    await settle();
    expect(store.storageNeedsSigning).toBe(true);

    isGatewayAuthorized.mockImplementationOnce(async () => 'unauthorized');
    await store.connectStorage();
    expect(isGatewayAuthorized).toHaveBeenCalledTimes(1);
    expect(connect).not.toHaveBeenCalled();
    expect(store.storageNeedsSigning).toBe(false);
    expect(store.buckets).toEqual([]);
    expect(store.bucketsError).toBeNull();
  });
});
