import { PaymentError } from './accounts';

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

/** A plan's caps; an absent key is no limit. */
export interface PlanLimits {
  /** Requests at once for the whole account, across its models and keys. */
  inference_max_in_flight?: number;
  /** A cap per model within that, by model id, name or glob; "*" for every other model. */
  inference?: { models: Record<string, { maxInFlight: number }> };
  storage_gb?: number;
  delivery_gb_month?: number;
}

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

export interface PlanTerms {
  id: string;
  name: string;
  fee_cents: number;
  period: string;
  included_cents: number;
  limits: PlanLimits;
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
  plan_terms?: PlanTerms;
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

type Fetch = typeof fetch;

interface Call {
  baseUrl: string;
  token: string;
  signal?: AbortSignal;
  fetchImpl?: Fetch;
}

const path = (account: string) => `/v1/admin/accounts/${encodeURIComponent(account.toLowerCase().replace(/^0x/, ''))}`;

async function request<T>(
  c: Call,
  method: 'GET' | 'PUT' | 'DELETE',
  url: string,
  opts: { body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${c.token}` };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  const doFetch = c.fetchImpl ?? ((...args: Parameters<Fetch>) => fetch(...args));
  const res = await doFetch(`${c.baseUrl}${url}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: c.signal,
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not JSON: the status says enough.
  }
  if (!res.ok) {
    const e = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new PaymentError(res.status, e?.code ?? `http_${res.status}`, e?.message ?? `HTTP ${res.status}`);
  }
  return body as T;
}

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
    return await request<CustomerAccount>(c, 'GET', path(account));
  } catch (e) {
    if (isNotRegistered(e)) return null;
    throw e;
  }
}

export const readLimits = (c: Call, account: string) => request<AccountLimits>(c, 'GET', `${path(account)}/limits`);

/** Sets the account's own limits, replacing any set before. */
export const putLimits = (c: Call, account: string, own: OwnLimits, idempotencyKey: string) =>
  request<AccountLimits>(c, 'PUT', `${path(account)}/limits`, { body: { limits: own }, idempotencyKey });

/** Removes the account's own limits: it is back on its plan's. */
export const clearLimits = (c: Call, account: string, idempotencyKey: string) =>
  request<AccountLimits>(c, 'DELETE', `${path(account)}/limits`, { idempotencyKey });

export function listTransactions(
  c: Call,
  account: string,
  q: { type?: 'topup' | 'charge'; cursor?: string | null },
): Promise<TransactionsPage> {
  const p = new URLSearchParams();
  if (q.type) p.set('type', q.type);
  if (q.cursor) p.set('cursor', q.cursor);
  const qs = p.toString();
  return request<TransactionsPage>(c, 'GET', `${path(account)}/transactions${qs ? `?${qs}` : ''}`).then((r) => ({
    transactions: r.transactions ?? [],
    next_cursor: r.next_cursor ?? null,
  }));
}

/** A plan as the cluster manager sees it (GET /v1/admin/plans), at its current version. */
export interface AdminPlan extends PlanTerms {
  public: boolean;
  version: number;
  retired_at: string | null;
  /** Where "Talk to us" goes for a plan agreed one to one. */
  contact: string | null;
  accounts: number;
  default: boolean;
}

/** Every plan, public or not, retired or not. */
export const listPlans = (c: Call) =>
  request<{ plans: AdminPlan[] | null }>(c, 'GET', '/v1/admin/plans').then((r) => r.plans ?? []);

/**
 * Puts the account on a plan from now, with no card subscription (a fee is
 * invoiced outside the service); answers its limits. 409 `paid_by_card` when
 * the account pays its plan by card, `plan_retired` for a retired plan.
 */
export const assignPlan = (c: Call, account: string, plan: string, idempotencyKey: string) =>
  request<AccountLimits>(c, 'PUT', `${path(account)}/plan`, { body: { plan }, idempotencyKey });
