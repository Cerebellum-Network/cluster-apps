// Plans (D30): the catalogue from payment-service GET /v1/plans and the
// account's plan, in the words the console shows. Pure functions, unit-tested.
// Shapes follow ddc-node's cluster/payment-service/openapi.yaml.
import { money } from './format';

/** A plan's caps; an absent key is no limit. `inference` is the inference gateway's profile. */
export interface PlanLimits {
  /** Requests at once for the whole account, across all its models and keys. */
  inference_max_in_flight?: number;
  /** A cap per model under that ("*" for every model the plan doesn't name). */
  inference?: { models: Record<string, { maxInFlight: number }> };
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
  /** The cluster team's e-mail address. */
  contact: string;
}

/** The credits to try the cluster gives (GET /v1/plans `trials`); 0 is none. */
export interface Trials {
  signup_cents: number;
  card_cents: number;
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

/** PUT /v1/accounts/{account}/plan. */
export interface PlanChange {
  plan: string;
  next_plan: string | null;
  next_at: string | null;
  /** Where to pay a paid plan's first fee; the plan starts once it is paid. */
  checkout_url: string | null;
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
export const feeText = (p: Plan): string => `${money(p.fee_cents / 100)} a month`;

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
  /** The plan's display name; the id when the catalogue doesn't list it (a private plan). */
  name: string;
  fee: string | null;
  /** The line under it: the next fee, a move at the period's end, or a failed fee. */
  detail: string | null;
  tone: 'neutral' | 'warning';
}

export function planState(
  account: { plan: string; plan_status?: string; plan_ends_at?: string; next_plan?: string } | null,
  plans: Plan[] | null,
  card: { brand: string | null; last4: string | null } | null,
  now: Date,
): PlanState | null {
  if (!account) return null;
  const find = (id: string) => plans?.find((p) => p.id === id);
  const mine = find(account.plan);
  const name = mine?.name ?? account.plan;
  const fee = mine ? (isPaid(mine) ? feeText(mine) : 'No monthly fee') : null;
  if (account.plan_ends_at && account.next_plan) {
    const next = find(account.next_plan)?.name ?? account.next_plan;
    return { name, fee, detail: `Moves to ${next} on ${dayLabel(account.plan_ends_at)}`, tone: 'neutral' };
  }
  if (account.plan_status === 'past_due') {
    return { name, fee, detail: 'The last fee didn’t go through. Stripe will try the card again.', tone: 'warning' };
  }
  if (mine && isPaid(mine)) {
    const to = card?.last4 ? ` to card ···· ${card.last4}` : '';
    return { name, fee, detail: `Next fee on ${dayLabel(nextPeriod(now))}${to}`, tone: 'neutral' };
  }
  return { name, fee, detail: null, tone: 'neutral' };
}

// ── Plan lines in a month's bill (mockup boards 9 and 10) ───────────────────

/** One line of the bill or the balance box. */
export interface PlanBillLine {
  item: string;
  sub: string;
  /** USD; negative for what the plan's included use takes off. */
  amount: number;
}

/** What a month's bill and balance box say about the plan. */
export interface PlanBill {
  /** "Pro plan, December" / "Pro plan, 11–30 Nov", paid by card. */
  fees: PlanBillLine[];
  /** "Included with Pro", taken off the bill (negative). */
  included: PlanBillLine[];
  feeTotal: number;
  includedTotal: number;
  /** The month's plan, by its fee; "your plan" when the month has none. */
  plan: string;
}

type PaymentLike = { kind: string; status: string; amount_cents: number; created_at: string; reason?: string | null };

const paidIn = (p: PaymentLike, month: string) =>
  p.status === 'succeeded' && (p.created_at ?? '').slice(0, 7) === month;

/** The period a plan fee or included use paid on `at` covers: the whole month on the 1st, else the rest of it. */
function periodLabel(at: string): string {
  const d = new Date(at);
  return d.getUTCDate() === 1 ? d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }) : restOfMonthLabel(d);
}

/**
 * The month's plan fees and included use, from the payments (a plan_fee names
 * its plan in `reason`; included use is a credit with reason `included`).
 * `nameOf` turns a plan id into its name (the catalogue); the included use
 * takes the name of the month's plan fee, else "your plan".
 */
export function planBill(
  payments: PaymentLike[] | null | undefined,
  month: string,
  nameOf: (id: string) => string,
): PlanBill {
  const out: PlanBill = { fees: [], included: [], feeTotal: 0, includedTotal: 0, plan: 'your plan' };
  if (!payments) return out;
  const mine = payments.filter((p) => paidIn(p, month)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let plan = 'your plan';
  for (const p of mine.filter((x) => x.kind === 'plan_fee')) {
    const name = p.reason ? nameOf(p.reason) : 'Plan';
    plan = name;
    const amount = p.amount_cents / 100;
    out.fees.push({
      item: `${name} plan, ${periodLabel(p.created_at)}`,
      sub: `paid by card, ${dayLabel(p.created_at)}`,
      amount,
    });
    out.feeTotal += amount;
  }
  for (const p of mine.filter((x) => x.kind === 'credit' && x.reason === 'included')) {
    const amount = -p.amount_cents / 100;
    const full = new Date(p.created_at).getUTCDate() === 1;
    out.included.push({
      item: `Included with ${plan}`,
      sub: full ? periodLabel(p.created_at) : `prorated, ${periodLabel(p.created_at)}`,
      amount,
    });
    out.includedTotal += amount;
  }
  out.plan = plan;
  return out;
}

/**
 * A plan's name by its id: the public catalogue, then the plans agreed one to
 * one; an id in neither (a retired plan) reads capitalised.
 */
export function planNamer(
  plans: Pick<Plan, 'id' | 'name'>[] | null | undefined,
  custom: Pick<CustomPlan, 'id' | 'name'>[] | null | undefined,
): (id: string) => string {
  const names = new Map([...(custom ?? []), ...(plans ?? [])].map((p) => [p.id, p.name]));
  return (id) => names.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1);
}

/** How a credit reads in the balance box. */
export function creditLabel(reason: string | null | undefined, planName: string): string {
  switch (reason) {
    case 'included':
      return `Included with ${planName}`;
    case 'trial_signup':
    case 'trial_card':
      return 'Credit to try';
    default:
      return 'Credit';
  }
}

// ── Plan allowances on Storage and Delivery (mockup boards 7 and 8) ─────────

type MonthUsage = {
  current_month: { month: string; days_covered: number; days_in_month: number };
  months: { month: string; usage: { stored_byte_months: string; transferred_bytes: string } }[];
};

const GB = 1e9;
const gb = (bytes: number): string => (bytes / GB >= 100 ? (bytes / GB).toFixed(0) : (bytes / GB).toFixed(1));

/** The open month's usage from the bills, or null while they load or for a new account. */
function openMonth(bills: MonthUsage | null | undefined) {
  if (!bills) return null;
  return bills.months.find((m) => m.month === bills.current_month.month) ?? null;
}

/**
 * Storage against the plan's quota: the bytes held on average this month so
 * far (the bills count byte-months; the console has no live total), against
 * the plan's storage_gb. Null while the plan or the bills are unknown.
 */
export function storageAllowance(bills: MonthUsage | null | undefined, plan: Plan | null | undefined): string | null {
  if (!plan) return null;
  const limit = plan.limits.storage_gb;
  // No per-account storage figure yet (D41): the plan's allowance alone.
  if (!bills) return limit == null ? `No storage limit on ${plan.name}` : `${limit} GB of storage on ${plan.name}`;
  const m = openMonth(bills);
  const cm = bills.current_month;
  const byteMonths = m ? Number(m.usage.stored_byte_months) : 0;
  const held = cm && cm.days_covered > 0 ? (byteMonths * cm.days_in_month) / cm.days_covered : 0;
  if (limit == null) return `${gb(held)} GB held on average this month · no storage limit on ${plan.name}`;
  return `${gb(held)} GB of ${limit} GB on ${plan.name}, held on average this month`;
}

/** Data served this month against the plan's monthly delivery allowance. Null while unknown. */
export function deliveryAllowance(bills: MonthUsage | null | undefined, plan: Plan | null | undefined): string | null {
  if (!plan) return null;
  const limit = plan.limits.delivery_gb_month;
  // No per-account delivery figure yet: the plan's allowance alone.
  if (!bills)
    return limit == null ? `No monthly delivery limit on ${plan.name}` : `${limit} GB a month on ${plan.name}`;
  const m = openMonth(bills);
  const served = m ? Number(m.usage.transferred_bytes) : 0;
  if (limit == null) return `${gb(served)} GB served this month · no monthly limit on ${plan.name}`;
  return `${gb(served)} GB of ${limit} GB this month on ${plan.name}`;
}
