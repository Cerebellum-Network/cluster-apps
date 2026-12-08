// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The wallet hook as @cef-ai/wallet-react 3.1.1 behaves: its `hasKeys` moves only on connect/resume/logout,
// while the connector's live `hasKeys()` also sees a step-up made by a bare `signer.sign()`.
const live = { keys: false };
const signs = { fail: false };
const signer = {
  type: 'sr25519',
  address: '5Ab',
  publicKey: new Uint8Array([1]),
  isReady: async () => true,
  sign: vi.fn(async () => {
    if (signs.fail) throw new Error('refused');
    live.keys = true; // the passkey step-up warms the wallet
    return new Uint8Array([9]);
  }),
};
const wallet = {
  signer,
  publicKeyHex: 'ab',
  address: '5Ab',
  requestDelegation: vi.fn(),
};
vi.mock('@cef-ai/wallet-react', () => ({
  useWalletConnect: () => ({
    status: 'connected',
    wallet,
    error: null,
    hasKeys: false,
    connect: async () => wallet,
    createWallet: async () => wallet,
    resume: async () => wallet,
    logout: async () => {},
  }),
  createWalletConnector: () => ({ hasKeys: () => live.keys }),
}));

const { SessionProvider, useSession } = await import('./session');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
let seen: ReturnType<typeof useSession>;
const Probe = () => {
  seen = useSession();
  return null;
};

beforeEach(() => {
  live.keys = false;
  signs.fail = false;
  signer.sign.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const mount = () =>
  act(async () =>
    root.render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    ),
  );

describe('SessionProvider warmth', () => {
  it('is keyless after a reload, then warm once a signature steps the wallet up', async () => {
    await mount();
    expect(seen.hasKeys).toBe(false);
    await act(async () => {
      await seen.getSigner().sign(new Uint8Array([1]));
    });
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(seen.hasKeys).toBe(true);
  });

  it('reads the wallet again after a refused signature, and stays keyless', async () => {
    await mount();
    signs.fail = true;
    await act(async () => {
      await seen
        .getSigner()
        .sign(new Uint8Array([1]))
        .catch(() => {});
    });
    expect(seen.hasKeys).toBe(false);
  });

  it('hands out a signer that still signs and exposes the wallet identity', async () => {
    await mount();
    const s = seen.getSigner();
    expect(s.address).toBe('5Ab');
    expect(await s.isReady()).toBe(true);
  });
});
