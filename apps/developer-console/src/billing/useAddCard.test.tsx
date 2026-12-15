// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppStoreContext } from '../hooks';
import type { AppStore } from '../stores';
import type { CardSummary } from './api';
import { cardSignature, readCardBefore } from './checkout';
import { useAddCard } from './useAddCard';

const saveCard = vi.fn<(a: string) => Promise<string>>();
vi.mock('./useBilling', () => ({ usePaymentApi: () => ({ saveCard }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
let assign: ReturnType<typeof vi.fn>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  sessionStorage.clear();
  saveCard.mockReset();
  assign = vi.fn();
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign } as unknown as Location);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const store = { accountStore: { account: '0xAB', isReady: () => true } } as unknown as AppStore;
const CARD: CardSummary = { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 };

function mount() {
  const seen: ReturnType<typeof useAddCard>[] = [];
  const Probe = () => {
    seen.push(useAddCard());
    return null;
  };
  act(() =>
    root.render(
      <AppStoreContext.Provider value={store}>
        <Probe />
      </AppStoreContext.Provider>,
    ),
  );
  return () => seen.at(-1)!;
}

describe('Add a card', () => {
  it('starts the Stripe setup session at once and goes there, no dialog', async () => {
    let resolve!: (url: string) => void;
    saveCard.mockReturnValue(new Promise((r) => (resolve = r)));
    const hook = mount();
    let done!: Promise<boolean>;
    act(() => {
      done = hook().start(CARD);
    });
    expect(saveCard).toHaveBeenCalledWith('ab');
    expect(hook().starting).toBe(true);
    await act(async () => {
      resolve('https://checkout.stripe.test/setup');
      await done;
    });
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.test/setup');
    // The card before Stripe is kept so the return can tell when the new one lands.
    expect(readCardBefore()).toBe(cardSignature(CARD));
    expect(hook().starting).toBe(true);
  });

  it('ignores a second click while the session is being created', async () => {
    saveCard.mockResolvedValue('https://checkout.stripe.test/setup');
    const hook = mount();
    await act(async () => {
      await Promise.all([hook().start(null), hook().start(null)]);
    });
    expect(saveCard).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('says why when the session fails, and can be tried again', async () => {
    saveCard.mockRejectedValueOnce(new Error('card_unavailable'));
    const hook = mount();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook().start(null);
    });
    expect(ok).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(hook().starting).toBe(false);
    expect(hook().error).toBe("Couldn't open the card form. card_unavailable");

    saveCard.mockResolvedValueOnce('https://checkout.stripe.test/setup');
    await act(async () => {
      ok = await hook().start(null);
    });
    expect(ok).toBe(true);
    expect(hook().error).toBeNull();
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.test/setup');
  });
});
