// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ComputeProvider } from '~/compute/ComputeProvider';
import { AppStoreContext } from '~/hooks';
import type { AppStore } from '~/stores';
import { SessionContext, type Session } from '~/wallet/session';
import { GuideDialog } from './GuidePages';
import { AGENT_IMAGE, type GuideId } from './guides';

const { listOwnerBuckets, listSandboxes } = vi.hoisted(() => ({ listOwnerBuckets: vi.fn(), listSandboxes: vi.fn() }));
vi.mock('~/storage/ddc/ownerBuckets', () => ({ listOwnerBuckets }));
vi.mock('~/compute/computeConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/compute/computeConfig')>()),
  isComputeConfigured: () => true,
}));
vi.mock('~/compute/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/compute/client')>()),
  createComputeClient: () => ({ listSandboxes }),
}));
vi.mock('~/inference/gateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/inference/gateway')>()),
  listModels: async () => [],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUCKET = { id: '4116', owner: 'aa', hasBalance: true, isRemoved: false };
/** Longer than the guide's wait between two reads. */
const A_WHILE = 10_000;

let root: Root;
let host: HTMLElement;
let visibility: DocumentVisibilityState;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  localStorage.clear();
  // The inference guide also reads billing: nothing here reaches the network.
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('no network in tests')));
  listOwnerBuckets.mockReset().mockResolvedValue([]);
  listSandboxes.mockReset().mockResolvedValue({ items: [], next_cursor: null });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => new Promise<void>((r) => setTimeout(r, 0)));
};
const wait = async (ms: number) => {
  await act(async () => void vi.advanceTimersByTime(ms));
  await flush();
};
const show = async (state: DocumentVisibilityState) => {
  visibility = state;
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await flush();
};
const page = () => document.body.textContent ?? '';

/** Home's guide for a signed-in wallet. `hasKeys`: whether it signs without the passkey prompt. */
async function setup({ guide = 'agent' as GuideId | null, hasKeys = false } = {}) {
  const mint = vi.fn(async () => 'tok');
  const store = { accountStore: { account: 'aa', isReady: () => true, createInferenceApiKey: mint } };
  const render = async (id: GuideId | null) => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SessionContext.Provider value={{ hasKeys } as Session}>
            <AppStoreContext.Provider value={store as unknown as AppStore}>
              <ComputeProvider>
                <GuideDialog id={id} onClose={vi.fn()} onSwitch={vi.fn()} />
              </ComputeProvider>
            </AppStoreContext.Provider>
          </SessionContext.Provider>
        </MemoryRouter>,
      ),
    );
    await flush();
  };
  await render(guide);
  return { mint, render };
}

describe('the agent guide, opened before the account has a bucket', () => {
  it('notices the bucket cere login made, and asks for the signature only from Continue', async () => {
    const { mint } = await setup();
    expect(page()).toContain('Waiting for the agent’s sandbox');

    listOwnerBuckets.mockResolvedValue([BUCKET]);
    await wait(A_WHILE);
    expect(page()).toContain('your SSCP wallet signs a 30-day read token once');
    expect(mint).not.toHaveBeenCalled();

    const go = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Continue')!;
    await act(async () => go.click());
    await flush();
    expect(mint).toHaveBeenCalledTimes(1);
    expect(listSandboxes).toHaveBeenCalled();
  });

  it('shows the sandbox without a click when the wallet signs silently', async () => {
    await setup({ hasKeys: true });
    listOwnerBuckets.mockResolvedValue([BUCKET]);
    listSandboxes.mockResolvedValue({
      items: [
        {
          id: 'sb-1',
          status: 'running',
          image: { ref: AGENT_IMAGE },
          created_at: new Date().toISOString(),
        },
      ],
      next_cursor: null,
    });
    await wait(A_WHILE);
    expect(page()).toContain('The agent’s sandbox is running');
  });

  it('reads as soon as the tab is visible again, and not while it is hidden', async () => {
    await setup();
    await show('hidden');
    listOwnerBuckets.mockClear();
    await wait(A_WHILE);
    expect(listOwnerBuckets).not.toHaveBeenCalled();

    listOwnerBuckets.mockResolvedValue([BUCKET]);
    await show('visible');
    expect(listOwnerBuckets).toHaveBeenCalledTimes(1);
    expect(page()).toContain('your SSCP wallet signs a 30-day read token once');
  });

  it('keeps waiting through a failed read', async () => {
    await setup();
    listOwnerBuckets.mockRejectedValueOnce(new Error('index down')).mockResolvedValue([BUCKET]);
    await wait(A_WHILE);
    await wait(A_WHILE);
    expect(page()).toContain('your SSCP wallet signs a 30-day read token once');
  });

  it('starts no second read while one is under way', async () => {
    await setup();
    listOwnerBuckets.mockClear().mockReturnValue(new Promise(() => {}));
    await wait(A_WHILE);
    await wait(A_WHILE);
    await show('visible');
    expect(listOwnerBuckets).toHaveBeenCalledTimes(1);
  });

  it('stops once there is a bucket', async () => {
    await setup();
    listOwnerBuckets.mockResolvedValue([BUCKET]);
    await wait(A_WHILE);
    expect(page()).toContain('your SSCP wallet signs a 30-day read token once');
    listOwnerBuckets.mockClear();
    await wait(A_WHILE);
    await show('visible');
    expect(listOwnerBuckets).not.toHaveBeenCalled();
  });

  it('stops when the guide closes, and the other guide does not read', async () => {
    const { render } = await setup();
    listOwnerBuckets.mockClear();
    await wait(A_WHILE);
    expect(listOwnerBuckets).toHaveBeenCalled();
    for (const id of [null, 'inference'] as const) {
      await render(id);
      listOwnerBuckets.mockClear();
      await wait(A_WHILE);
      await show('visible');
      expect(listOwnerBuckets).not.toHaveBeenCalled();
    }
  });
});
