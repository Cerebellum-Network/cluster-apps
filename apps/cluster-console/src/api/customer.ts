import { PaymentError, type PaymentApi } from './payment';
import type { PlanLimits, PlanTerms } from './plans';

/**
 * One customer, from the Payment Service's admin routes for the cluster
 * manager (ddc-node cluster/payment-service), read and changed with the
 * manager's wallet delegation token:
 *  - `GET /v1/admin/accounts/{account}`: the account as its owner reads it
 *    (plan, live balance, what needs attention) with its email and name;
 *  - `GET|PUT|DELETE /v1/admin/accounts/{account}/limits`: its plan's limits,
 *    its own, and the two together (what the gateways get);
 *  - `GET /v1/admin/accounts/{account}/transactions`: top-ups, plan fees,
 *    credits and charges, newest first.
 */

/** An account's own limits: a key set to null lifts its plan's limit. */
export interface OwnLimits {
  inference_max_in_flight?: number | null;
  inference?: { models: Record<string, { maxInFlight: number } | null> } | null;
  storage_gb?: number | null;
  delivery_gb_month?: number | null;
}

export interface AccountLimits {
  account: string;
  plan: string;
  plan_limits: PlanLimits;
  /** null when the account has none of its own. */
  override: OwnLimits | null;
  /** The plan's with the account's own on top: what the gateways get. */
  limits: PlanLimits;
}

/** The live on-chain deposit, split by where it came from. */
export interface Balance {
  /** The whole active deposit, in planck (10^-10 CERE). */
  cere_planck: string;
  /** What is left of the top-ups through the Payment Service, at the price paid. */
  usd_cents: number;
  usd_micros: number;
  /** CERE put on the deposit any other way, in planck; "0" when none. */
  direct_planck: string;
}

export interface CustomerAccount {
  account: string;
  status: 'active' | 'suspended' | 'closed';
  email: string | null;
  name: string | null;
  plan: string;
  plan_status?: string;
  plan_ends_at?: string;
  next_plan?: string;
  plan_terms?: PlanTerms & { id: string; name: string };
  plan_paid_by_card: boolean;
  /** Absent when the service could not read the chain. */
  balance?: Balance;
  auto_topup: { threshold_cents: number; amount_cents: number; paused: string | null } | null;
  attention: string[];
}

export type TransactionType = 'topup' | 'charge' | 'plan_fee' | 'plan_credit' | 'credit';

export interface Transaction {
  type: TransactionType;
  at: string;
  usd_cents: number;
  /** Exact; positive for every type, the type tells the direction. */
  usd_micros: number;
  /** charge: CERE taken from what was put on the deposit directly. */
  direct_planck?: string;
  /** charge: the reading it was taken after. */
  period_start?: string;
  payment_id?: string;
  card_last4?: string;
  status?: string;
  /** plan_fee: the plan it paid for. */
  plan?: string;
  /** credit: why it was given (trial_signup, trial_card, or the cluster manager's reason). */
  reason?: string;
}

export interface TransactionsPage {
  transactions: Transaction[];
  next_cursor: string | null;
}

interface Call {
  api: PaymentApi;
  signal?: AbortSignal;
}

const path = (account: string) => `/v1/admin/accounts/${encodeURIComponent(account.toLowerCase().replace(/^0x/, ''))}`;

/** Every change carries an Idempotency-Key: one per change, held across retries. */
const once = (key: string) => ({ 'Idempotency-Key': key });

/** The service's answer for an account it does not know: 404 with this code. Any other 404 is a wrong URL or a service without the route. */
export const isNotRegistered = (e: unknown): boolean =>
  e instanceof PaymentError && e.status === 404 && e.code === 'not_registered';

/** The token is not accepted any more (expired, or revoked): ask the wallet again. */
export const isUnauthorized = (e: unknown): boolean => e instanceof PaymentError && e.status === 401;

/** An error as the person reads it: the manager's wallet is not the cluster's manager on the blockchain. */
export function explain(e: unknown): Error {
  if (e instanceof PaymentError && e.status === 403 && e.code === 'not_allowed')
    return new Error('This wallet is not the cluster’s manager on the blockchain.');
  return e instanceof Error ? e : new Error(String(e));
}

/** One customer; null when the account is not registered. */
export async function readCustomer(c: Call, account: string): Promise<CustomerAccount | null> {
  try {
    return await c.api.get<CustomerAccount>(path(account), c.signal);
  } catch (e) {
    if (isNotRegistered(e)) return null;
    throw e;
  }
}

export const readLimits = (c: Call, account: string) => c.api.get<AccountLimits>(`${path(account)}/limits`, c.signal);

/** Sets the account's own limits, replacing any set before. */
export const putLimits = (c: Call, account: string, own: OwnLimits, idempotencyKey: string) =>
  c.api.put<AccountLimits>(`${path(account)}/limits`, { limits: own }, once(idempotencyKey));

/** Removes the account's own limits: it is back on its plan's. */
export const clearLimits = (c: Call, account: string, idempotencyKey: string) =>
  c.api.delete<AccountLimits>(`${path(account)}/limits`, once(idempotencyKey));

export function listTransactions(
  c: Call,
  account: string,
  q: { type?: 'topup' | 'charge'; cursor?: string | null },
): Promise<TransactionsPage> {
  const p = new URLSearchParams();
  if (q.type) p.set('type', q.type);
  if (q.cursor) p.set('cursor', q.cursor);
  const qs = p.toString();
  return c.api.get<TransactionsPage>(`${path(account)}/transactions${qs ? `?${qs}` : ''}`, c.signal).then((r) => ({
    transactions: r.transactions ?? [],
    next_cursor: r.next_cursor ?? null,
  }));
}

/**
 * Puts the account on a plan from now, with no card subscription (a fee is
 * invoiced outside the service); answers its limits. 409 `paid_by_card` when
 * the account pays its plan by card, `plan_retired` for a retired plan.
 */
export const assignPlan = (c: Call, account: string, plan: string, idempotencyKey: string) =>
  c.api.put<AccountLimits>(`${path(account)}/plan`, { plan }, once(idempotencyKey));
