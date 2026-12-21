// What a plan card says, from the cluster's own plans and trials (GET
// /v1/plans) only. Pure functions, unit-tested; a figure with no source is
// left out, never filled in.
import { atOnce, isPaid, perModelLimit, type Plan, type Trials } from './plans';

/** A labelled row on a plan card. */
export interface PlanRow {
  label: string;
  value: string;
}

/** "$0", "$50": a plan's fee in whole dollars when it is, else with cents. */
export function feeAmount(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** "4 vCPU · 8 GiB": the plan's sandboxes at once; null unless the plan sets both. */
export function sandboxLimit(l: Pick<Plan['limits'], 'sandbox_vcpu' | 'sandbox_ram_gib'>): string | null {
  const { sandbox_vcpu: cpu, sandbox_ram_gib: gib } = l;
  return cpu == null || gib == null ? null : `${+cpu.toFixed(2)} vCPU · ${+gib.toFixed(2)} GiB`;
}

/**
 * The Billing plan card's one line: the two limits a developer meets first,
 * from the same figures as planRows (requests at once, then sandboxes, else
 * storage); null when the plan sets none of them.
 */
export function planSummary(p: Plan): string | null {
  const parts: string[] = [];
  const a = atOnce(p);
  if (a) parts.push(a.across === 'all models' ? `${a.n} model requests at once` : `${a.n} requests at once per model`);
  const { sandbox_vcpu: cpu, sandbox_ram_gib: gib } = p.limits;
  if (cpu != null && gib != null) parts.push(`${+cpu.toFixed(2)} vCPU, ${+gib.toFixed(2)} GiB for sandboxes`);
  if (parts.length < 2 && p.limits.storage_gb != null) parts.push(`${p.limits.storage_gb} GB storage`);
  return parts.length ? parts.join(' · ') : null;
}

/** The plan's one-line pitch: the plan has no text of its own, so it follows from its fee. */
export const planTagline = (p: Pick<Plan, 'fee_cents'>): string =>
  isPaid(p) ? 'Power your apps in production.' : 'Try things out. No commitment, pay as you go.';

/**
 * The plan card's rows (Included use, Inference, Storage, Delivery), only the
 * ones the plan sets (Sandboxes only when it sets both vCPU and GiB).
 * A visitor has no card, so a free plan shows the credits to try.
 */
export function planRows(p: Plan, trials: Trials | null, hasCard = false): PlanRow[] {
  const rows: PlanRow[] = [];
  if (p.included_cents > 0) rows.push({ label: 'Included use', value: `${feeAmount(p.included_cents)} a month` });
  else if (!isPaid(p) && !hasCard && trials) {
    const { signup_cents: signup, card_cents: card } = trials;
    if (signup > 0 && card > 0) {
      const full = trials.full_cents ?? signup + card;
      rows.push({ label: 'Included use', value: `${feeAmount(signup)} to start, ${feeAmount(full)} with a card` });
    } else if (card > 0) {
      rows.push({ label: 'Included use', value: `${feeAmount(card)} with a card` });
    } else if (signup > 0) {
      rows.push({ label: 'Included use', value: `${feeAmount(signup)} once` });
    }
  }
  const a = atOnce(p);
  if (a) {
    const cap = perModelLimit(p);
    rows.push({
      label: 'Inference',
      value:
        a.across === 'all models'
          ? `${a.n} requests at once${cap != null ? `, ${cap} per model` : ''}`
          : `${a.n} requests at once per model`,
    });
  }
  const sandboxes = sandboxLimit(p.limits);
  if (sandboxes) rows.push({ label: 'Sandboxes', value: sandboxes });
  if (p.limits.storage_gb != null) rows.push({ label: 'Storage', value: `${p.limits.storage_gb} GB` });
  if (p.limits.delivery_gb_month != null)
    rows.push({ label: 'Delivery', value: `${p.limits.delivery_gb_month} GB a month` });
  return rows;
}
