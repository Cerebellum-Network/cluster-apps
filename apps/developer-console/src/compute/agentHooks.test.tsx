// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { observable, runInAction } from 'mobx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppStoreContext } from '../hooks';
import type { AppStore } from '../stores';

const listAgents = vi.fn(async () => ({ agents: [], failed: [] }));
vi.mock('./agentStore', () => ({ listAgents: () => listAgents() }));

const { useAgentDefinitions } = await import('./agentHooks');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  listAgents.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const flush = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));

const wrap = (account: object, children: ReactNode) => (
  <AppStoreContext.Provider value={{ accountStore: account } as unknown as AppStore}>
    {children}
  </AppStoreContext.Provider>
);

describe('useAgentDefinitions', () => {
  // A plain component, not an observer: the hook itself must notice the store changing.
  const Probe = () => {
    useAgentDefinitions(['b1']);
    return null;
  };

  it('reads the buckets again when storage stops needing a signature, with the same bucket names', async () => {
    const account = observable({
      account: 'aa',
      isReady: () => true,
      storage: {},
      storageNeedsSigning: true,
    });
    await act(async () => root.render(wrap(account, <Probe />)));
    await flush();
    expect(listAgents).toHaveBeenCalledTimes(1);

    // Continue: the credential is minted, the bucket list is unchanged.
    await act(async () => runInAction(() => (account.storageNeedsSigning = false)));
    await flush();
    expect(listAgents).toHaveBeenCalledTimes(2);
  });

  it('does not read again when storage starts needing a signature', async () => {
    const account = observable({ account: 'aa', isReady: () => true, storage: {}, storageNeedsSigning: false });
    await act(async () => root.render(wrap(account, <Probe />)));
    await flush();
    await act(async () => runInAction(() => (account.storageNeedsSigning = true)));
    await flush();
    expect(listAgents).toHaveBeenCalledTimes(1);
  });
});
