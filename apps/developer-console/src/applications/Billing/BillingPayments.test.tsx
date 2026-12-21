// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, toCents, type Account, type Payment } from '~/billing/api';
import { readHeldTopUp, topUpKeys, type TopUpKeys } from '~/billing/topUpKey';
import { BillingPayments } from './BillingPayments';

const topUp = vi.fn();
vi.mock('~/billing/useBilling', () => ({ usePaymentApi: () => ({ topUp }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profile = (today: number): Account =>
  ({
    account: 'aa',
    status: 'active',
    card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 },
    auto_topup: null,
    topup_limits: { min_cents: 500, max_cents: 100_000, today_cents: today },
  }) as unknown as Account;
const paid = { amount_cents: 2500, status: 'succeeded', funding_status: 'queued', checkout_url: null } as Payment;

let root: Root;
let host: HTMLElement;
const clearIdem = vi.fn();
const onPaid = vi.fn();
const open = (today = 100_000, repeat = false) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <BillingPayments
        account="aa"
        profile={profile(today)}
        payments={[]}
        balance={0}
        onPaid={onPaid}
        onCancel={() => {}}
        idemKeyFor={() => ({ key: 'k1', repeat })}
        clearIdem={clearIdem}
      />,
    ),
  );
};
const close = () => {
  act(() => root.unmount());
  host.remove();
};
const button = (name: RegExp) =>
  [...host.querySelectorAll('button')].find((b) => name.test(b.textContent || b.getAttribute('aria-label') || ''))!;
const press = async (name: RegExp) => act(async () => button(name).click());

describe('a saved-card top-up without an answer', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(close);

  it('is on hold before it is sent, and after a reload the same amount is offered again, today’s limit used up or not', async () => {
    topUp.mockImplementation(async () => {
      expect(readHeldTopUp('aa')?.key).toBe('k1');
      throw new ApiError(0, 'The service did not respond.');
    });
    open();
    await press(/^Add \$25/);
    expect(host.textContent).toMatch(/couldn’t confirm the \$25\.00 top-up/);
    expect(clearIdem).not.toHaveBeenCalled();
    close();

    topUp.mockResolvedValue(paid);
    open(0, true);
    expect(host.textContent).toMatch(/couldn’t confirm the \$25\.00 top-up/);
    await press(/^Close$/);
    expect(button(/^Add \$25/).disabled).toBe(false);
    await press(/^Add \$25/);
    expect(topUp).toHaveBeenLastCalledWith('aa', 2500, false, 'k1');
    expect(host.textContent).toMatch(/\$25\.00 paid, charged once/);
    expect(clearIdem).toHaveBeenCalledOnce();
    expect(onPaid).toHaveBeenCalledWith(2500);
  });

  it('a first try that was refused is let go; a refused retry keeps the key', async () => {
    topUp.mockRejectedValue(new ApiError(409, 'limit', 'topup_limit'));
    open();
    await press(/^Add \$25/);
    expect(clearIdem).toHaveBeenCalledOnce();
    close();
    vi.clearAllMocks();
    open(100_000, true);
    await press(/^Close$/);
    await press(/^Add \$25/);
    expect(clearIdem).not.toHaveBeenCalled();
    expect(readHeldTopUp('aa')?.key).toBe('k1');
  });
});

describe('a held top-up, then a payment with another card', () => {
  // Wired as the Billing page wires it; a new set is a reloaded page.
  let keys: TopUpKeys;
  let n: number;
  const assign = vi.fn();
  const openPage = () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() =>
      root.render(
        <BillingPayments
          account="aa"
          profile={profile(100_000)}
          payments={[]}
          balance={0}
          onPaid={onPaid}
          onCancel={() => {}}
          idemKeyFor={(a, newCard) => keys.keyFor('aa', toCents(a), newCard)}
          clearIdem={(k) => keys.clear('aa', k)}
        />,
      ),
    );
  };
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    n = 0;
    keys = topUpKeys(() => `k${++n}`);
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign } as unknown as Location);
    // The saved card's $25 gets no answer: it is held under k1.
    topUp.mockRejectedValueOnce(new ApiError(0, 'The service did not respond.'));
  });
  afterEach(() => {
    close();
    vi.restoreAllMocks();
  });
  const holdThenOtherCard = async () => {
    openPage();
    await press(/^Add \$25/);
    expect(readHeldTopUp('aa')?.key).toBe('k1');
    await press(/^Close$/);
    await press(/^Pay with a different card/);
    await press(/^Continue to payment/);
    expect(topUp).toHaveBeenLastCalledWith('aa', 2500, true, 'k2');
    expect(readHeldTopUp('aa')?.key).toBe('k1');
  };
  const savedCardAgain = async () => {
    topUp.mockResolvedValueOnce(paid);
    await press(/^Close$/);
    await press(/^Pay with Visa/);
    await press(/^Add \$25/);
    expect(topUp).toHaveBeenLastCalledWith('aa', 2500, false, 'k1');
    expect(host.textContent).toMatch(/\$25\.00 paid, charged once/);
    expect(readHeldTopUp('aa')).toBeNull();
  };

  it('back from an abandoned Checkout, the saved card goes out under the held key', async () => {
    topUp.mockResolvedValueOnce({ ...paid, status: 'pending', checkout_url: 'https://checkout.stripe.test/s' });
    await holdThenOtherCard();
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.test/s');
    close();
    keys = topUpKeys(() => `k${++n}`);
    openPage();
    expect(host.textContent).toMatch(/couldn’t confirm the \$25\.00 top-up/);
    topUp.mockResolvedValueOnce(paid);
    await press(/^Close$/);
    await press(/^Add \$25/);
    expect(topUp).toHaveBeenLastCalledWith('aa', 2500, false, 'k1');
  });
  it('after the other card was refused, the saved card goes out under the held key', async () => {
    topUp.mockRejectedValueOnce(new ApiError(409, 'A new card can pay up to $100.00 a day.', 'topup_limit'));
    await holdThenOtherCard();
    await savedCardAgain();
  });
  it('after the other card got no answer, the saved card goes out under the held key', async () => {
    topUp.mockRejectedValueOnce(new ApiError(0, 'The service did not respond.'));
    await holdThenOtherCard();
    await savedCardAgain();
  });
});
