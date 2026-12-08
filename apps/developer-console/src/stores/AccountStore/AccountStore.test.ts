// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionInput } from './types';

// The gateway's /auth/status is a signed request; count who asks it.
const isGatewayAuthorized = vi.fn(async () => true);

vi.mock('~/storage/ddc/bucketStorage', () => ({
  createBucketStorage: () => ({ isGatewayAuthorized, listBuckets: async () => [], resetCredentials: () => {} }),
}));
vi.mock('~/storage/ddc/chainClient', () => ({
  createChainClient: () => ({ getDeposit: async () => 0n, getBalance: async () => 0n }),
}));
vi.mock('~/storage/ddc/gatewayClient', () => ({ createGatewayClient: () => ({}) }));

const { AccountStore } = await import('./AccountStore');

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
