import { describe, expect, it } from 'vitest';

import {
  accountBar,
  FUNDING_GIVE_UP_MS,
  onItsWay,
  pendingCents,
  pendingDeposits,
  shouldPollFunding,
  stuckDeposits,
} from './accountBar';

const CARD = 'Add a card to unlock $9 more in credits. Nothing is charged until they are used.';
const base = { balance: 5, runwayDays: 40, cardStrip: null, payments: [] };
const credit = (funding_status: string | null, amount_cents = 100) =>
  ({ kind: 'credit', status: 'succeeded', reason: 'trial_signup', funding_status, amount_cents }) as never;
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

  it('is not red at $0 while a credit or top-up is on its way', () => {
    expect(accountBar({ ...base, balance: 0, payments: [credit('queued')] })).toBeNull();
    expect(accountBar({ ...base, balance: 0, payments: [topup('in_block')] })).toBeNull();
    expect(accountBar({ ...base, balance: 0, payments: [credit('finalized')] })?.tone).toBe('red');
    // The card offer still shows meanwhile; a stuck deposit still comes first.
    expect(accountBar({ ...base, balance: 0, cardStrip: CARD, payments: [credit('signed')] })?.tone).toBe('green');
    expect(accountBar({ ...base, balance: 0, payments: [credit('queued'), topup('held')] })?.tone).toBe('amber');
  });
});

describe('stuckDeposits', () => {
  it('counts held, expired and failed deposits of paid money only', () => {
    expect(
      stuckDeposits([topup('held'), topup('failed'), topup('finalized'), topup(null), topup('held', 100, 'failed')]),
    ).toHaveLength(2);
  });
});

describe('pendingDeposits', () => {
  it('counts paid adds whose deposit is queued, signed, submitted or in a block', () => {
    const all = [
      credit('queued'),
      topup('signed'),
      topup('submitted'),
      topup('in_block'),
      topup('finalized'),
      topup('held'),
      topup(null),
      topup('queued', 500, 'failed'),
      { kind: 'plan_fee', status: 'succeeded', funding_status: 'queued', amount_cents: 900 } as never,
    ];
    expect(pendingDeposits(all)).toHaveLength(4);
    expect(pendingDeposits(null)).toEqual([]);
  });

  it('sums what is on its way, in cents', () => {
    expect(pendingCents([credit('queued'), topup('signed', 2000), topup('finalized')])).toBe(2100);
    expect(pendingCents(null)).toBe(0);
    expect(onItsWay(100)).toBe('$1.00 on its way to your balance');
  });
});

describe('shouldPollFunding', () => {
  const since = 1_000_000;
  it('polls while a deposit is under way, for two minutes at most', () => {
    expect(shouldPollFunding([credit('queued')], since, since + 5_000)).toBe(true);
    expect(shouldPollFunding([credit('in_block')], since, since + FUNDING_GIVE_UP_MS - 1)).toBe(true);
    expect(shouldPollFunding([credit('queued')], since, since + FUNDING_GIVE_UP_MS)).toBe(false);
    expect(FUNDING_GIVE_UP_MS).toBe(120_000);
  });

  it('stops once nothing is pending', () => {
    expect(shouldPollFunding([credit('finalized'), topup('held')], since, since + 5_000)).toBe(false);
    expect(shouldPollFunding([], since, since)).toBe(false);
    expect(shouldPollFunding(null, since, since)).toBe(false);
  });
});
