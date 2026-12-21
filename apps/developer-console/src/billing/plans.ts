// Plans (D30): the catalogue from payment-service GET /v1/plans and the
// account's plan, in the words the console shows. Pure functions, unit-tested.
// Shapes follow ddc-node's cluster/payment-service/openapi.yaml.
import { brandName, money } from './format';

/** A plan's caps; an absent key is no limit. `inference` is the inference gateway's profile. */
export interface PlanLimits {
  /** Requests at once for the whole account, across all its models and keys. */
  inference_max_in_flight?: number;
  /** A cap per model under that ("*" for every model the plan doesn't name). */
  inference?: { models: Record<string, { maxInFlight: number }> };
  /** Sandboxes at once: vCPU (may be fractional) and GiB of RAM. */
  sandbox_vcpu?: number;
  sandbox_ram_gib?: number;
  storage_gb?: number;
  delivery_gb_month?: number;
}

/** One public plan at its current version (GET /v1/plans). */
export interface Plan {
  id: string;
  name: string;
  /** Per month, by card; 0 for a free plan. */
  fee_cents: number;
  period: 'month';
  /** Credited to the balance at each month's start. */
  included_cents: number;
  limits: PlanLimits;
  /** As many accounts are on it as the cluster allows: no account can move onto it now. */
  sold_out?: boolean;
}

/**
 * A plan agreed one to one that the cluster shows as "Talk to us" (GET
 * /v1/plans `custom`): set on the Cluster Console's Plans page.
 */
export interface CustomPlan {
  id: string;
  name: string;
  /** The cluster team's e-mail address; null when the cluster has set none. */
  contact: string | null;
}

/** The Custom plan the cluster always offers (its seeded id), when /v1/plans lists none. */
export const DEFAULT_CUSTOM: CustomPlan = { id: 'custom', name: 'Custom', contact: null };

/** The Custom cards to show: the cluster's, or the default one; never none. */
export function customOffers(custom: CustomPlan[] | null | undefined): CustomPlan[] {
  return custom && custom.length > 0 ? custom : [DEFAULT_CUSTOM];
}

/** The Custom card's text. */
export function customBlurb(cluster: string): string {
  return `Higher limits on inference, sandboxes, storage and delivery, agreed with the team that runs ${cluster || 'this cluster'}.`;
}

/** The credits to try the cluster gives (GET /v1/plans `trials`); 0 is none. */
export interface Trials {
  signup_cents: number;
  card_cents: number;
  /** What a new account can have in all, once it has added a card (absent before payment-service reports it). */
  full_cents?: number;
}

/**
 * The Inference notice for an account with no balance yet (mockup board 1):
 * the card trial when the cluster gives one and the account has no card yet,
 * else just how billing works. Never an amount the cluster does not give.
 */
export function startNotice(trials: Trials | null, hasCard: boolean): string {
  if (trials && trials.card_cents > 0 && !hasCard) {
    return `Add a card to start: you get ${money(trials.card_cents / 100)} to try, then pay only for what you use.`;
  }
  return 'Add funds to start: you pay only for what you use.';
}

/**
 * The strip that asks an account with no card yet to add one, for the card
 * trial (Home and Inference): saving a card is Stripe in setup mode, so it
 * charges nothing. The card brings the account up to the full trial (making
 * up a sign-up credit it missed), so the strip offers the full trial less the
 * trial credits already received (`received`, USD, as `trialCreditsReceived`)
 * — the same figure as the header's credits summary. Null when the cluster
 * gives no card trial, the account has a card, or nothing is left to unlock.
 */
export function cardCreditStrip(trials: Trials | null, hasCard: boolean, received: number): string | null {
  if (!trials || hasCard || trials.card_cents <= 0) return null;
  const receivedCents = Math.round(received * 100);
  const offer = (trials.full_cents ?? trials.signup_cents + trials.card_cents) - receivedCents;
  if (offer <= 0) return null;
  const tail = 'Nothing is charged until they are used.';
  if (receivedCents > 0) return `Add a card to unlock ${money(offer / 100)} more in credits. ${tail}`;
  return `Add a card to get ${money(offer / 100)} in credits. ${tail}`;
}

/**
 * The credits to try a plan card states (mockup boards 0 and 12), the same on
 * the sign-in page and in Change plan: on the cluster's free plan, to someone
 * with no card on file yet. The cluster gives them on sign-up and on the first
 * card (once per card); never an amount it does not give.
 */
export function trialLines(plan: Pick<Plan, 'fee_cents'>, trials: Trials | null, hasCard: boolean): string[] {
  if (isPaid(plan) || !trials || hasCard) return [];
  const out: string[] = [];
  if (trials.signup_cents > 0) out.push(`${money(trials.signup_cents / 100)} to try when you sign up`);
  if (trials.card_cents > 0) out.push(`${money(trials.card_cents / 100)} to try with your first card`);
  return out;
}

/** PUT /v1/accounts/{account}/plan. */
export interface PlanChange {
  plan: string;
  next_plan: string | null;
  next_at: string | null;
  /**
   * Where Stripe takes the payment: a paid plan's first fee (Checkout), or a
   * move up's difference the bank wants the cardholder to confirm (the
   * invoice's page). Either way the plan starts once it is paid.
   */
  checkout_url: string | null;
}

/**
 * What a refused plan change tells the developer, by the service's error code
 * (never its own text): a declined card, a plan that can't be chosen now
 * (sold out, retired, set by the cluster), or anything else.
 */
export function planChangeError(code: string | null | undefined): string {
  switch (code) {
    case 'card_declined':
      return 'Your card was declined. Your plan stays as it is. You can replace the card on this page.';
    case 'sold_out':
    case 'plan_retired':
    case 'conflict':
    case 'paid_by_card':
      return 'This plan can’t be chosen right now. Your plan stays as it is.';
    case 'account_suspended':
      return 'This account is suspended, so its plan can’t change. Talk to the cluster team.';
    default:
      return 'Something went wrong and your plan stays as it is. Try again in a minute.';
  }
}

export const isPaid = (p: Pick<Plan, 'fee_cents'>) => p.fee_cents > 0;

/** Requests at once per model for every model the plan doesn't name ("*"); null when unlimited. */
export const perModelLimit = (p: Plan): number | null => p.limits.inference?.models?.['*']?.maxInFlight ?? null;

/**
 * The plan's requests at once, as a card or a line states it: the whole
 * account's number, or, for a plan that sets only a cap per model, that.
 */
export function atOnce(p: Plan): { n: number; across: 'all models' | 'per model' } | null {
  const total = p.limits.inference_max_in_flight;
  if (total != null) return { n: total, across: 'all models' };
  const n = perModelLimit(p);
  return n != null ? { n, across: 'per model' } : null;
}

/** "$50 a month", or "$0 a month". */
export const feeText = (p: Pick<Plan, 'fee_cents'>): string => `${money(p.fee_cents / 100)} a month`;

/** The plan card's lines (mockup boards 0 and 12), only the ones the plan sets. */
export function planLines(p: Plan): string[] {
  const out: string[] = [];
  if (p.included_cents > 0) out.push(`${money(p.included_cents / 100)} of use included a month`);
  const a = atOnce(p);
  if (a)
    out.push(a.across === 'all models' ? `${a.n} requests at once, all models` : `${a.n} requests at once per model`);
  const cap = perModelLimit(p);
  if (a?.across === 'all models' && cap != null) out.push(`at most ${cap} on one model`);
  if (p.limits.storage_gb != null) out.push(`${p.limits.storage_gb} GB storage`);
  if (p.limits.delivery_gb_month != null) out.push(`${p.limits.delivery_gb_month} GB delivery a month`);
  return out;
}

/** The 1st of next month, UTC: when plan fees fall. */
export function nextPeriod(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/**
 * A monthly amount for what is left of this month (to the 1st, UTC), to the
 * nearest cent: what the first fee and the first month's included use come to
 * when a paid plan starts mid-month. Stripe prorates the fee by the second, so
 * this is the estimate shown before paying; the charge is Stripe's.
 */
export function restOfMonth(cents: number, now: Date): number {
  const end = nextPeriod(now);
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1));
  const full = end.getTime() - start.getTime();
  const part = end.getTime() - now.getTime();
  if (cents <= 0 || part <= 0) return 0;
  if (part >= full) return cents;
  return Math.round((cents * part) / full);
}

/** "11–30 Nov": today to the month's last day. */
export function restOfMonthLabel(now: Date): string {
  const last = new Date(nextPeriod(now).getTime() - 1);
  const mon = last.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const from = now.getUTCDate();
  return from === last.getUTCDate() ? `${from} ${mon}` : `${from}–${last.getUTCDate()} ${mon}`;
}

/** "Jan 1" for a fee date or a move. */
export const dayLabel = (iso: string | Date): string =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Plans cheapest first; the catalogue already is, this keeps it so. */
export const byFee = (ps: Plan[]): Plan[] =>
  [...ps].sort((a, b) => a.fee_cents - b.fee_cents || a.id.localeCompare(b.id));

/**
 * The Inference page's plan line (mockup boards 1 and 3): the account's plan
 * and its limit, then the next plan up, if any. Null while either is unknown.
 */
export function planLine(
  current: string | null | undefined,
  plans: Plan[] | null,
): { now: string; next: string | null } | null {
  if (!current || !plans) return null;
  const sorted = byFee(plans);
  const mine = sorted.find((p) => p.id === current);
  if (!mine) return null;
  const a = atOnce(mine);
  const now = a
    ? `${mine.name}: up to ${a.n} requests at once ${a.across === 'all models' ? 'across all models' : 'per model'}.`
    : `${mine.name}.`;
  const up = sorted.find((p) => p.fee_cents > mine.fee_cents && atOnce(p) != null);
  const next = up ? `${up.name}: ${atOnce(up)!.n} at once for ${feeText(up)}.` : null;
  return { now, next };
}

/** The account's plan as the Billing card states it. */
export interface PlanState {
  /** The plan's name: the catalogue's, else the account's own terms (a retired or private plan), else its id. */
  name: string;
  /** Its fee; null for a plan whose price the console can't state (one the cluster set, not paid by card). */
  fee: string | null;
  /** The line under it: the next fee, a move at the period's end, a failed fee, an end. */
  detail: string | null;
  tone: 'neutral' | 'warning';
  /** The fee failed: the card should be replaced. */
  replaceCard: boolean;
  /** Stripe's page to pay the failed fee on; null when there is none to show. */
  payUrl: string | null;
}

type PlanAccount = {
  plan: string;
  plan_status?: string;
  plan_pay_url?: string;
  plan_ends_at?: string;
  next_plan?: string;
  plan_terms?: Pick<Plan, 'id' | 'name' | 'fee_cents'>;
  plan_paid_by_card?: boolean;
};

export function planState(
  account: PlanAccount | null,
  plans: Plan[] | null,
  card: { brand: string | null; last4: string | null } | null,
  now: Date,
): PlanState | null {
  if (!account) return null;
  const find = (id: string) => plans?.find((p) => p.id === id);
  const listed = find(account.plan);
  const terms = account.plan_terms?.id === account.plan ? account.plan_terms : undefined;
  const name = listed?.name ?? terms?.name ?? account.plan;
  // A plan off the catalogue states a price only when it is the card's fee.
  const priced = listed ?? (terms && (account.plan_paid_by_card || terms.fee_cents === 0) ? terms : undefined);
  const fee = priced ? (isPaid(priced) ? feeText(priced) : 'No monthly fee') : null;
  const out = (detail: string | null, tone: PlanState['tone'] = 'neutral', replaceCard = false): PlanState => ({
    name,
    fee,
    detail,
    tone,
    replaceCard,
    payUrl: null,
  });
  // An ended plan states no fee: none is charged any more.
  if (account.plan_status === 'canceled')
    return { ...out('This plan has ended. No more fees are charged.'), fee: null };
  // Before a scheduled move: the fee is owed now.
  if (account.plan_status === 'past_due') {
    const payUrl = account.plan_pay_url ?? null;
    return {
      ...out(
        payUrl
          ? 'The last fee didn’t go through. Pay it now on Stripe, where your bank can ask you to confirm, or replace the card.'
          : 'The last fee didn’t go through. Stripe will try the card again; replace the card to pay with another one.',
        'warning',
        true,
      ),
      payUrl,
    };
  }
  if (account.plan_ends_at && account.next_plan) {
    const next = find(account.next_plan)?.name ?? account.next_plan;
    return out(`Moves to ${next} on ${dayLabel(account.plan_ends_at)}`);
  }
  if (priced && isPaid(priced) && (listed ? account.plan_paid_by_card !== false : true)) {
    const to = card?.last4 ? `, to ${brandName(card.brand)} •••• ${card.last4}` : '';
    return out(`Next fee on ${dayLabel(nextPeriod(now))}${to}`);
  }
  return out(null);
}

// ── The plan fee in a month (Billing's month card) ───────────────────────────

/** "Pro plan, December" (or "Pro plan, 11–30 Nov"), paid by card on a day, and what it cost. */
export interface PlanFeeLine {
  item: string;
  /** The plan's name. */
  plan: string;
  sub: string;
  /** USD. */
  amount: number;
}

type PaymentLike = { kind: string; status: string; amount_cents: number; created_at: string; reason?: string | null };

/** The period a plan fee paid on `at` covers: the whole month on the 1st, else the rest of it. */
function periodLabel(at: string): string {
  const d = new Date(at);
  return d.getUTCDate() === 1 ? d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }) : restOfMonthLabel(d);
}

/**
 * The month's plan fees, from the payments (a plan_fee names its plan in
 * `reason`), oldest first: the month card's "Pro plan, December · paid by card
 * · $50.00". A fee is paid by card and never comes off the balance; the plan's
 * included use is a Plan credit row in Transactions.
 */
export function planFees(
  payments: PaymentLike[] | null | undefined,
  month: string,
  nameOf: (id: string) => string,
): PlanFeeLine[] {
  if (!payments) return [];
  return payments
    .filter((p) => p.kind === 'plan_fee' && p.status === 'succeeded' && (p.created_at ?? '').slice(0, 7) === month)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((p) => ({
      plan: p.reason ? nameOf(p.reason) : 'plan',
      item: `${p.reason ? nameOf(p.reason) : 'Plan'} plan, ${periodLabel(p.created_at)}`,
      sub: `paid by card, ${dayLabel(p.created_at)}`,
      amount: p.amount_cents / 100,
    }));
}

/**
 * The month's included use (a succeeded `credit` with reason `included`),
 * as USD: what the plan put on the balance, the board's "Included with Pro".
 */
export function includedUse(payments: PaymentLike[] | null | undefined, month: string): number {
  return (payments ?? [])
    .filter(
      (p) =>
        p.kind === 'credit' &&
        p.reason === 'included' &&
        p.status === 'succeeded' &&
        (p.created_at ?? '').slice(0, 7) === month,
    )
    .reduce((sum, p) => sum + p.amount_cents / 100, 0);
}

/**
 * A plan's name by its id: the public catalogue, the plans agreed one to one,
 * then the account's own plan (its terms name a retired or private plan); an
 * id in none of them reads capitalised.
 */
export function planNamer(
  plans: Pick<Plan, 'id' | 'name'>[] | null | undefined,
  custom: Pick<CustomPlan, 'id' | 'name'>[] | null | undefined,
  own?: Pick<Plan, 'id' | 'name'> | null,
): (id: string) => string {
  const names = new Map([...(own ? [own] : []), ...(custom ?? []), ...(plans ?? [])].map((p) => [p.id, p.name]));
  return (id) => names.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1);
}

// ── Plan allowances on Storage and Delivery (mockup boards 7 and 8) ─────────

/**
 * The plan's storage quota, as Storage states it. The console has no
 * per-account storage figure yet (D41), so it is the allowance alone. Null
 * while the plan is unknown.
 */
export function storageAllowance(plan: Pick<Plan, 'name' | 'limits'> | null | undefined): string | null {
  if (!plan) return null;
  const limit = plan.limits.storage_gb;
  return limit == null ? `No storage limit on ${plan.name}` : `${limit} GB of storage on ${plan.name}`;
}

/** The plan's monthly delivery allowance, as Delivery states it; the allowance alone. Null while unknown. */
export function deliveryAllowance(plan: Pick<Plan, 'name' | 'limits'> | null | undefined): string | null {
  if (!plan) return null;
  const limit = plan.limits.delivery_gb_month;
  return limit == null ? `No monthly delivery limit on ${plan.name}` : `${limit} GB a month on ${plan.name}`;
}

/**
 * The terms the account pays on now: its own (the version it is on, which may
 * be older than the catalogue's, a version pinned or kept to its next period),
 * else the catalogue's. What a move is priced against: the service charges a
 * move up the difference from these, not from the catalogue's fee.
 */
export function termsInForce(
  account: { plan: string; plan_terms?: Plan } | null | undefined,
  plans: Plan[] | null | undefined,
): Plan | null {
  if (account?.plan_terms && account.plan_terms.id === account.plan) return account.plan_terms;
  return accountPlan(account, plans);
}

/** The account's plan with its terms: the catalogue's, else the account's own (a retired or private plan). */
export function accountPlan(
  account: { plan: string; plan_terms?: Plan } | null | undefined,
  plans: Plan[] | null | undefined,
): Plan | null {
  if (!account) return null;
  return (
    plans?.find((p) => p.id === account.plan) ?? (account.plan_terms?.id === account.plan ? account.plan_terms : null)
  );
}

/** The trial credits the account received (succeeded `credit`s with a `trial_*` reason), as USD. */
export function trialCreditsReceived(payments: PaymentLike[] | null | undefined): number {
  return (payments ?? [])
    .filter((p) => p.kind === 'credit' && p.status === 'succeeded' && (p.reason ?? '').startsWith('trial_'))
    .reduce((sum, p) => sum + p.amount_cents / 100, 0);
}

/**
 * The header's credits summary: what the trial gave, and what a card still
 * unlocks (null with a card, or when the cluster gives no card trial).
 */
export function creditsSummary(
  trials: Trials | null,
  hasCard: boolean,
  received: number,
): { received: number; unlock: number | null; full: number | null } {
  const full = trials ? (trials.full_cents ?? trials.signup_cents + trials.card_cents) / 100 : null;
  const unlock = !trials || hasCard || trials.card_cents <= 0 ? null : Math.max(0, (full ?? 0) - received);
  return { received, unlock: unlock && unlock > 0 ? unlock : null, full: full && full > 0 ? full : null };
}
