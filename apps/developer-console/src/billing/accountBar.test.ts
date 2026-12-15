import { describe, expect, it } from 'vitest';

import { accountBar, stuckDeposits } from './accountBar';

const CARD = 'Add a card to unlock $9 more in credits. Nothing is charged until they are used.';
const base = { balance: 5, runwayDays: 40, cardStrip: null, payments: [] };
const topup = (funding_status: string | null, amount_cents = 2000, status = 'succeeded') =>
  ({ kind: 'topup_card', status, funding_status, amount_cents }) as never;

describe('accountBar', () => {
  it('shows nothing for a funded account with a card', () => {
    expect(accountBar(base)).toBeNull();
    expect(accountBar({ ...base, balance: null, runwayDays: null })).toBeNull();
  });

  it('is green with the card offer while there is no card', () => {
    expect(accountBar({ ...base, cardStrip: CARD })).toEqual({
      tone: 'green',
      message: CARD,
      action: { label: 'Add a card', to: '/billing?card=1' },
    });
  });

  it('is red at $0 with a card on file, and green when a free card credit is the fix', () => {
    expect(accountBar({ ...base, balance: 0 })?.tone).toBe('red');
    expect(accountBar({ ...base, balance: 0 })?.action.to).toBe('/billing?add=1');
    expect(accountBar({ ...base, balance: 0, cardStrip: CARD })?.tone).toBe('green');
  });

  it('is amber when the balance runs out within three days', () => {
    const bar = accountBar({ ...base, balance: 0.4, runwayDays: 1.2 });
    expect(bar?.tone).toBe('amber');
    expect(bar?.message).toBe('Balance $0.40, about 1 day left at this month’s pace.');
    expect(accountBar({ ...base, balance: 0.4, runwayDays: 3 })).toBeNull();
    expect(accountBar({ ...base, balance: 0.4, runwayDays: -1 })).toBeNull();
  });

  it('puts a paid top-up that has not reached the balance first', () => {
    const bar = accountBar({ ...base, balance: 0, payments: [topup('held'), topup('expired', 500)] });
    expect(bar?.tone).toBe('amber');
    expect(bar?.message).toMatch(/^\$25(\.00)? you paid hasn’t reached your balance yet/);
  });
});

describe('stuckDeposits', () => {
  it('counts held, expired and failed deposits of paid money only', () => {
    expect(
      stuckDeposits([topup('held'), topup('failed'), topup('finalized'), topup(null), topup('held', 100, 'failed')]),
    ).toHaveLength(2);
  });
});
