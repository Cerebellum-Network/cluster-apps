// Plans (D30): the catalogue from payment-service GET /v1/plans and the
// account's plan, in the words the console shows. Pure functions, unit-tested.
// Shapes follow ddc-node's cluster/payment-service/openapi.yaml.
import { money } from './format';

/** A plan's caps; an absent key is no limit. `inference` is the inference gateway's profile. */
export interface PlanLimits {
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

/** "$50 a month", or "$0 a month". */
export const feeText = (p: Plan): string => `${money(p.fee_cents / 100)} a month`;

/** The plan card's lines (mockup boards 0 and 12), only the ones the plan sets. */
export function planLines(p: Plan): string[] {
  const out: string[] = [];
  if (p.included_cents > 0) out.push(`${money(p.included_cents / 100)} of use included a month`);
  const n = perModelLimit(p);
  if (n != null) out.push(`${n} requests at once per model`);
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
  const n = perModelLimit(mine);
  const now = n != null ? `${mine.name}: up to ${n} requests at once per model.` : `${mine.name}.`;
  const up = sorted.find((p) => p.fee_cents > mine.fee_cents && perModelLimit(p) != null);
  const next = up ? `${up.name}: ${perModelLimit(up)} at once for ${feeText(up)}.` : null;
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
