import type { PaymentApi } from './payment';

/**
 * The cluster's plan catalogue (M15): the Payment Service's `/v1/admin/plans…`,
 * called with the cluster manager's delegation token (api/payment.ts).
 */

/** One model pattern's limit, in the inference gateway's profile format. */
export interface ModelLimit {
  maxInFlight: number;
}

export interface PlanLimits {
  /** Requests at once for the whole account, across all its models and keys. */
  inference_max_in_flight?: number;
  /** A cap per model under that, in the inference gateway's profile format. */
  inference?: { models: Record<string, ModelLimit> };
  storage_gb?: number;
  delivery_gb_month?: number;
}

/** What a version of a plan sets: its fee, its included use, its limits. */
export interface PlanTerms {
  fee_cents: number;
  period: 'month';
  included_cents: number;
  limits: PlanLimits;
}

/** A plan as the cluster manager sees it, at its current version. */
export interface AdminPlan extends PlanTerms {
  id: string;
  name: string;
  /** Offered to every account; a plan that isn't is agreed one to one. */
  public: boolean;
  version: number;
  /** How many accounts may be on it at once; null is no cap. */
  for_sale: number | null;
  retired_at: string | null;
  /** Where "Talk to us" goes for a plan agreed one to one; null: none, and the Developer Console doesn't show it. */
  contact: string | null;
  /** Accounts with this plan as their own now (not those on it as the default). */
  accounts: number;
  /** Of them, pinned to an older version. */
  pinned: number;
  /** The cluster's default plan: every account with no plan of its own is on it. */
  default: boolean;
  /** On the default plan only: the accounts on it without choosing it (0 elsewhere). */
  default_accounts: number;
}

export type ApplyTo = 'all' | 'new_accounts';

export interface NewPlan {
  id: string;
  name: string;
  public: boolean;
  for_sale: number | null;
  terms: PlanTerms;
}

/** A plan's own settings, apart from its terms; only what is present changes. */
export interface PlanSettings {
  name?: string;
  public?: boolean;
  /** null: no cap. */
  for_sale?: number | null;
  /** null: no "Talk to us". */
  contact?: string | null;
  retired?: boolean;
}

/** Every change carries an Idempotency-Key: one per change, held across retries. */
const once = (key: string) => ({ 'Idempotency-Key': key });

const plan = (id: string) => `/v1/admin/plans/${encodeURIComponent(id)}`;

export const plansApi = (api: PaymentApi) => ({
  list: (signal?: AbortSignal) => api.get<{ plans: AdminPlan[] }>('/v1/admin/plans', signal),
  update: (id: string, s: PlanSettings, key: string) => api.patch<AdminPlan>(plan(id), s, once(key)),
  create: (p: NewPlan, key: string) =>
    api.post<PlanTerms & { id: string; name: string }>('/v1/admin/plans', p, once(key)),
  publish: (id: string, terms: PlanTerms, applyTo: ApplyTo, key: string) =>
    api.post<{ version: number; pinned: number; moving: number; at?: string }>(
      `${plan(id)}/versions`,
      { terms, apply_to: applyTo },
      once(key),
    ),
  unpin: (id: string, key: string) => api.post<{ accounts: number; at: string }>(`${plan(id)}/unpin`, {}, once(key)),
});

/**
 * The cluster's selling settings (console backend, GET /capacity): each
 * model's capacity as the manager sells it, and how far past it the plans
 * may sell. Config of the console backend, not read from the nodes.
 */
export interface CapacitySettings {
  overcommit_percent: number;
  models: { model: string; capacity: number }[];
  source: string;
}
