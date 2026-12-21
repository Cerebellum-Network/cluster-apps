// Billing data layer: payment-service (account, balance, statements,
// payments, top-ups, card), read as the connected wallet with its delegation
// token, following ddc-node's cluster/payment-service/openapi.yaml. What was
// used live comes from the gateways (billing/usage.ts), not from here.
import { billingConfig as config } from './billingConfig';
import type { CustomPlan, Plan, PlanChange, Trials } from './plans';

// ── Shapes ────────────────────────────────────────────────────────────────
// payment-service (ddc-node cluster/payment-service, openapi.yaml). Money is
// integer cents; the service never sends floats.
export type CardSummary = {
  brand: string | null;
  last4: string | null;
  exp_month: number | null;
  exp_year: number | null;
};

export interface AutoTopup {
  threshold_cents: number;
  amount_cents: number;
  /** Why auto top-up stopped charging: the card was declined, the bank asked the cardholder, or a cap. */
  paused: 'declined' | 'requires_action' | 'cap' | null;
}

/** GET /v1/accounts/{account}. */
export interface Account {
  account: string;
  status: 'active' | 'suspended' | 'closed';
  card?: CardSummary | null;
  auto_topup: AutoTopup | null;
  spend_alert_cents: number | null;
  plan: string;
  /** The plan fee's state: past_due while Stripe retries a failed fee. */
  plan_status?: 'active' | 'past_due' | 'canceled';
  /**
   * Only while past_due: Stripe's page for the overdue fee, the bank's
   * confirmation included. Absent when the service couldn't read it just now
   * (or is older).
   */
  plan_pay_url?: string;
  /** Set with next_plan when a move at the period's end is scheduled. */
  plan_ends_at?: string;
  next_plan?: string;
  /**
   * The plan in force at the version the account is on. A retired or private
   * (Custom) plan is not on /v1/plans, so this is where its name and terms come from.
   */
  plan_terms?: Plan;
  /**
   * The plan's fee is a card subscription: a dearer plan moves it, the
   * difference charged to that card. False on a free plan and on one the
   * cluster set (no card): a paid plan from there goes through Checkout.
   */
  plan_paid_by_card?: boolean;
  /**
   * The active on-chain deposit, read live; omitted when the chain read fails.
   * `usd_*` is what is left of the service's top-ups at the price paid;
   * `direct_planck` is CERE put on the deposit any other way.
   */
  balance?: { cere_planck: string; usd_cents: number; usd_micros?: number; direct_planck?: string };
  /** What one top-up (auto top-up included) may take; the service refuses others with invalid_amount. */
  topup_limits?: {
    min_cents: number;
    max_cents: number;
    /** The most one top-up may take now: less than max_cents when the day's or a new card's limit leaves less; absent on an older service. */
    today_cents?: number;
  };
  /** auto_topup_paused, auto_topup_off, auto_topup_limited, funding_held, funding_failed. */
  attention: string[];
}

export type PaymentKind = 'topup_checkout' | 'topup_card' | 'topup_auto' | 'plan_fee' | 'credit';
export type PaymentStatus =
  | 'created'
  | 'checkout_open'
  | 'processing'
  | 'requires_action'
  | 'succeeded'
  | 'failed'
  | 'canceled'
  | 'refunded'
  | 'disputed';
export type FundingStatus =
  | 'queued'
  | 'signed'
  | 'submitted'
  | 'in_block'
  | 'finalized'
  | 'held'
  | 'expired'
  | 'failed'
  | 'canceled';

/** One payment or credit: GET /v1/accounts/{account}/payments, POST …/topups. */
export interface Payment {
  id: string;
  account: string;
  kind: PaymentKind;
  amount_cents: number;
  currency: 'usd';
  status: PaymentStatus;
  /** The on-chain deposit that follows a paid top-up; null until it succeeds. */
  funding_status: FundingStatus | null;
  /** Set only by the top-up call while Stripe Checkout is open. */
  checkout_url: string | null;
  failure?: string | null;
  /** A credit's reason (trial_signup, trial_card, included, …) or the plan id a plan_fee paid; null for top-ups. */
  reason?: string | null;
  created_at: string;
}

// ── Transport ─────────────────────────────────────────────────────────────
/**
 * One month of the account's money, as the service built it from its balance
 * snapshots (GET /v1/accounts/{pk}/statements, newest first). A charge is what
 * the chain took from the balance; it moves once a charge period, with the
 * balance. `estimate` is the open month's only.
 */
export interface Statement {
  /** YYYY-MM. */
  month: string;
  status: 'open' | 'closing' | 'final';
  totals: {
    payments_in_cents?: number;
    payments_in_micros?: number;
    credits_in_cents?: number;
    cere_deposited_planck?: string;
    charges_cere_planck?: string;
    charges_usd_cents?: number;
    charges_usd_micros?: number;
    debt_usd_cents?: number;
    closing_balance_cents?: number;
  };
  estimate: { month_total_cents: number; month_total_micros?: number; runway_days: number } | null;
  csv_url: string | null;
}

/**
 * GET /v1/prices: the cluster's unit prices from the chain
 * (DdcClusters.ClustersGovParams), in USD as exact decimal strings, per
 * compute unit: one CPU-second, one GiB-second of RAM, one GPU unit (one
 * H100-second) — the units DAC charges. Public; the service caches a minute.
 */
export interface Prices {
  cluster_id: string;
  read_at: string;
  cpu_usd_per_unit: string;
  ram_usd_per_unit: string;
  gpu_usd_per_unit: string;
  /** Storage and delivery, per MiB-month and per MiB, and per request (absent on an older service). */
  storage_usd_per_mib_month?: string;
  transfer_usd_per_mib?: string;
  put_usd_per_request?: string;
  get_usd_per_request?: string;
}

/**
 * The balance in dollars: what is left of the service's top-ups, in whole
 * cents (`usd_cents`). null when the service couldn't read it from the chain.
 */
export const balanceUsd = (acc: Account): number | null =>
  acc.balance ? (acc.balance.usd_micros != null ? acc.balance.usd_micros / 1e6 : acc.balance.usd_cents / 100) : null;

/** The `?type` filter of /transactions: a top-up filter leaves the plan rows out. */
export type TransactionType = 'topup' | 'charge';

/**
 * One line of GET /v1/accounts/{pk}/transactions, newest first. A top-up is a
 * payment that succeeded; a charge is one balance reading in which the chain
 * took something from the deposit. A plan fee is a paid plan's fee, paid by
 * card (the balance is unchanged); a plan credit is that plan's included use,
 * credited to the balance; a credit is any other credit to the balance (a
 * trial, or one the cluster gave), with why in `reason`. `usd_cents` is
 * positive for every type: `type` says
 * the direction. A charge's `usd_cents` comes off the service's top-ups at the
 * price paid, its `direct_planck` off CERE deposited directly.
 */
export interface Transaction {
  type: TransactionType | 'plan_fee' | 'plan_credit' | 'credit';
  at: string;
  usd_cents: number;
  /** Exact amount in micro-dollars; absent on an older service (fall back to `usd_cents`). */
  usd_micros?: number;
  /** Charge only: CERE taken from the direct deposit, in planck. */
  direct_planck?: string;
  /** Charge only: where the period the charge covers starts (`at` is where it ends). */
  period_start?: string;
  /** Not on a charge. */
  payment_id?: string;
  /** Not on a charge; while the paying card is still the saved one. */
  card_last4?: string;
  /** Not on a charge: the payment's status. */
  status?: string;
  /** Plan fee only: the plan it paid for. */
  plan?: string;
  /** Credit only: why it was given (`trial_signup`, `trial_card`, or the cluster's reason). */
  reason?: string;
}

export interface TransactionPage {
  transactions: Transaction[];
  next_cursor: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  /** payment-service's stable error code (`card_declined`, `not_registered`, …); null when absent. */
  readonly code: string | null;
  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * What a failed read of the account says, by its status (never the service's
 * own text, as planChangeError): a session the service no longer takes, or a
 * failure to try again after.
 */
export function accountLoadError(e: unknown): string {
  if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
    return 'Your session has expired. Sign in again to see your billing.';
  }
  return 'Your billing couldn’t be loaded right now. Try again in a minute.';
}

/**
 * A charge whose outcome is unknown: no answer (status 0) or a server error.
 * The charge may have gone through, so the user must not be told it didn't.
 */
export const isUnconfirmed = (e: unknown): boolean => !(e instanceof ApiError) || e.status === 0 || e.status >= 500;

/**
 * The wallet delegation token payment-service takes as `Authorization: Bearer`
 * (the session's `DelegationHandle`). null in the dev `?account=` view, which
 * has no wallet: payment-service then answers 401.
 */
export interface BillingAuth {
  getToken(): Promise<string>;
  /** Forces a re-mint; called once on a 401. */
  refresh(): Promise<string>;
}

/** The error body: payment-service's {"error": {code, message}}, or the old flat {"error": "…"}. */
async function readError(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`;
  let code: string | null = null;
  try {
    const body = await res.json();
    const err = body?.error;
    if (err && typeof err === 'object') {
      if (typeof err.message === 'string' && err.message) message = err.message;
      if (typeof err.code === 'string') code = err.code;
    } else if (err) {
      message = String(err);
    }
  } catch {
    /* not JSON */
  }
  return new ApiError(res.status, message, code);
}

async function send(url: string, init: RequestInit | undefined, token: string | null): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  try {
    return await fetch(url, { ...init, headers });
  } catch {
    throw new ApiError(0, 'The service did not respond.');
  }
}

/** A token, or a definite (4xx) refusal: nothing was sent, so nothing was charged. */
async function token(get: () => Promise<string>): Promise<string> {
  try {
    return await get();
  } catch {
    throw new ApiError(401, 'Your wallet did not authorize billing. Sign in again.', 'unauthorized');
  }
}

async function call<T>(url: string, init?: RequestInit, auth?: BillingAuth | null): Promise<T> {
  let res = await send(url, init, auth ? await token(() => auth.getToken()) : null);
  // A token that expired or was revoked between mint and use: re-mint once.
  // Safe to repeat — every call that creates something carries an Idempotency-Key.
  if ((res.status === 401 || res.status === 403) && auth)
    res = await send(url, init, await token(() => auth.refresh()));
  if (!res.ok) throw await readError(res);
  return res.json() as Promise<T>;
}

const json = (body: unknown, idempotencyKey?: string): RequestInit => ({
  headers: {
    'content-type': 'application/json',
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
  },
  body: JSON.stringify(body),
});

export const newIdempotencyKey = () => crypto.randomUUID();

/** payment-service keys accounts as lowercase hex, no 0x. */
export const normalizeAccount = (pk: string) => pk.trim().toLowerCase().replace(/^0x/, '');

/** Dollars as typed (two decimals) to the integer cents payment-service takes. */
export const toCents = (usd: number): number => Math.round(usd * 100);

// ── payment-service ───────────────────────────────────────────────────────
/** How many payments the console reads at most (the service pages at PAYMENTS_PAGE_SIZE). */
export const PAYMENTS_CAP = 500;
/** How many transactions the CSV takes at most (the service keeps 12 months). */
export const TRANSACTIONS_CAP = 5000;

/**
 * payment-service, authorized as the connected wallet. Checkout's return URLs
 * are the service's own config (STRIPE_SUCCESS_URL, STRIPE_CANCEL_URL,
 * STRIPE_CARD_SUCCESS_URL), so the console sends none: they must point at this
 * console's `/billing?checkout=success|cancelled|card`.
 */
export function paymentApi(auth: BillingAuth | null, base = config.paymentUrl) {
  const acct = (account: string) => `${base}/v1/accounts/${account}`;
  const account = async (a: string): Promise<Account | null> => {
    try {
      return await call<Account>(acct(a), undefined, auth);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not_registered') return null;
      throw e;
    }
  };
  return {
    /** The account, or null when it is not registered yet. */
    account,
    /** Registers the account (an upsert: safe to repeat) and records the terms version shown. */
    register: (a: string, termsVersion: string, email?: string | null, turnstileToken?: string | null) => {
      const init = json({ terms_version: termsVersion, ...(email ? { email } : {}) }, newIdempotencyKey());
      return call<Account>(
        `${acct(a)}/register`,
        {
          method: 'POST',
          ...init,
          headers: {
            ...(init.headers as Record<string, string>),
            ...(turnstileToken ? { 'X-Turnstile-Token': turnstileToken } : {}),
          },
        },
        auth,
      );
    },
    /**
     * The active on-chain deposit in USD, or null for an account not registered
     * yet. A registered account whose balance the service could not read is an
     * error, never a zero.
     */
    balance: async (a: string): Promise<number | null> => {
      const acc = await account(a);
      if (!acc) return null;
      if (!acc.balance) throw new ApiError(503, 'The balance is unavailable right now.', 'unavailable');
      return balanceUsd(acc);
    },
    /**
     * The cluster's unit prices. null when the service doesn't serve them yet
     * (404 on the route); a 503 (not readable from the chain yet) is an error.
     */
    prices: async (): Promise<Prices | null> => {
      try {
        return await call<Prices>(`${base}/v1/prices`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    /**
     * The account's months, newest first; none for an account not registered
     * yet; null when the service doesn't serve statements yet (404 on the
     * route), so the page can say so instead of $0.
     */
    statements: async (a: string): Promise<Statement[] | null> => {
      try {
        return (await call<{ statements: Statement[] }>(`${acct(a)}/statements`, undefined, auth)).statements;
      } catch (e) {
        // An account not registered yet has no months; any other 404 is the route missing.
        if (e instanceof ApiError && e.status === 404) return e.code === 'not_registered' ? [] : null;
        throw e;
      }
    },
    /**
     * One page of top-ups and charges, newest first (50 a page; the service
     * covers the last 12 months). `type` filters; `cursor` is the previous
     * page's `next_cursor`. No page for an account not registered yet; null
     * when the service doesn't serve transactions yet (404 on the route).
     */
    transactions: async (a: string, type?: TransactionType, cursor?: string): Promise<TransactionPage | null> => {
      const q = new URLSearchParams();
      if (type) q.set('type', type);
      if (cursor) q.set('cursor', cursor);
      const qs = q.toString();
      try {
        return await call<TransactionPage>(`${acct(a)}/transactions${qs ? `?${qs}` : ''}`, undefined, auth);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404)
          return e.code === 'not_registered' ? { transactions: [], next_cursor: null } : null;
        throw e;
      }
    },
    /** Every page of top-ups and charges for `type`, newest first, up to `cap` (for the CSV). */
    allTransactions: async (a: string, type?: TransactionType, cap = TRANSACTIONS_CAP): Promise<Transaction[]> => {
      const out: Transaction[] = [];
      let cursor: string | undefined;
      do {
        const page = await call<TransactionPage>(
          `${acct(a)}/transactions?${new URLSearchParams({ ...(type ? { type } : {}), ...(cursor ? { cursor } : {}) })}`,
          undefined,
          auth,
        );
        out.push(...page.transactions);
        cursor = page.transactions.length > 0 ? (page.next_cursor ?? undefined) : undefined;
      } while (cursor && out.length < cap);
      return out.slice(0, cap);
    },
    /** Payments and credits, newest first, up to `cap`. */
    payments: async (a: string, cap = PAYMENTS_CAP): Promise<Payment[]> => {
      const out: Payment[] = [];
      let cursor: string | null = null;
      do {
        const q: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
        const page: { payments: Payment[]; next_cursor: string | null } = await call(
          `${acct(a)}/payments${q}`,
          undefined,
          auth,
        );
        out.push(...page.payments);
        cursor = page.payments.length > 0 ? page.next_cursor : null;
      } while (cursor && out.length < cap);
      return out.slice(0, cap);
    },
    /**
     * Top up `amountCents`. With a saved card (and not `newCard`) it is charged
     * off-session and comes back `processing`; otherwise — or when the bank
     * wants the cardholder — it comes back `checkout_open` with a
     * `checkout_url`. A declined card is a 402 `card_declined`. The key is held
     * by the caller across retries, so a retry cannot charge twice; it is tied
     * to the amount and `newCard`, since another body under the same key is
     * refused.
     */
    topUp: (a: string, amountCents: number, newCard: boolean, idempotencyKey: string) =>
      call<Payment>(
        `${acct(a)}/topups`,
        {
          method: 'POST',
          ...json({ amount_cents: amountCents, ...(newCard ? { new_card: true } : {}) }, idempotencyKey),
        },
        auth,
      ),
    /** Stripe Checkout in setup mode: saves a card without charging; it becomes the saved card. */
    saveCard: (a: string) =>
      call<{ checkout_url: string }>(
        `${acct(a)}/card`,
        { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() } },
        auth,
      ).then((r) => r.checkout_url),
    /** Turns auto top-up on or updates it; also clears a pause. Needs a saved card (409 card_required). */
    setAutoTopUp: (a: string, thresholdCents: number, amountCents: number) =>
      call<Account>(
        acct(a),
        {
          method: 'PATCH',
          ...json({ auto_topup: { threshold_cents: thresholdCents, amount_cents: amountCents } }),
        },
        auth,
      ),
    disableAutoTopUp: (a: string) => call<Account>(acct(a), { method: 'PATCH', ...json({ auto_topup: null }) }, auth),
    /**
     * The public plans, cheapest first, the plans agreed one to one with a
     * "Talk to us" address, and the credits to try. No token: the catalogue is public.
     */
    plans: () =>
      call<{ plans: Plan[]; custom?: CustomPlan[]; trials?: Trials }>(`${base}/v1/plans`).then((r) => ({
        plans: r.plans,
        custom: r.custom ?? [],
        trials: r.trials ?? { signup_cents: 0, card_cents: 0 },
      })),
    /**
     * Move to `plan`. A paid plan from a free one answers with a `checkout_url`
     * for its first fee (the plan starts once paid); a free plan from a paid one
     * is scheduled for the period's end (`next_plan`, `next_at`); choosing the
     * plan the account is on takes a scheduled move back. The key is the caller's,
     * held across retries.
     */
    changePlan: (a: string, plan: string, idempotencyKey: string) =>
      call<PlanChange>(`${acct(a)}/plan`, { method: 'PUT', ...json({ plan }, idempotencyKey) }, auth),
  };
}

export type PaymentApi = ReturnType<typeof paymentApi>;
