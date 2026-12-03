// Pure view-model functions for the Billing page, kept free of React so the
// rules are easy to test and read: payments (statuses), transactions (rows, CSV) and months.

import type { Payment, PaymentKind, Transaction } from './api';
import { num, shortDate, usdExact } from './format';

export const n = (s: string | null | undefined) => (s == null ? 0 : Number(s));

// ── Payments (payment-service) ──────────────────────────────────────────────
/** Payments that add to the balance: top-ups and credits. A plan fee does not. */
const ADDS_TO_BALANCE: ReadonlySet<PaymentKind> = new Set(['topup_checkout', 'topup_card', 'topup_auto', 'credit']);
const KINDS: Record<PaymentKind, string> = {
  topup_checkout: 'Top-up',
  topup_card: 'Top-up',
  topup_auto: 'Auto top-up',
  plan_fee: 'Plan fee',
  credit: 'Credit',
};

export const paymentKindLabel = (k: string): string =>
  KINDS[k as PaymentKind] ?? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export type StatusTone = 'neutral' | 'success' | 'warning';

/**
 * What a payment's row says. A paid top-up reaches the balance only once its
 * on-chain deposit is finalized, so "paid" alone is not "added".
 */
export function paymentStatus(p: Payment): { label: string; tone: StatusTone } {
  switch (p.status) {
    case 'created':
      // Not at Stripe yet — or never: a Checkout Stripe refused to open stays
      // here for good, so it must not read as a payment still to come.
      return { label: 'Not completed', tone: 'neutral' };
    case 'checkout_open':
      return { label: 'Awaiting payment', tone: 'neutral' };
    case 'processing':
      return { label: 'Processing', tone: 'neutral' };
    case 'requires_action':
      return { label: 'Needs confirmation', tone: 'warning' };
    case 'failed':
      return { label: p.failure ? 'Declined' : 'Failed', tone: 'warning' };
    case 'canceled':
      return { label: 'Canceled', tone: 'neutral' };
    case 'refunded':
      return { label: 'Refunded', tone: 'neutral' };
    case 'disputed':
      return { label: 'Disputed', tone: 'warning' };
    case 'succeeded':
      if (!ADDS_TO_BALANCE.has(p.kind)) return { label: 'Paid', tone: 'success' };
      switch (p.funding_status) {
        case 'finalized':
          return { label: 'Added', tone: 'success' };
        case 'held':
          return { label: 'On hold', tone: 'warning' };
        case 'expired':
        case 'failed':
          return { label: 'Deposit delayed', tone: 'warning' };
        default:
          return { label: 'Adding to balance', tone: 'neutral' };
      }
    default:
      return { label: String(p.status), tone: 'neutral' };
  }
}

export function daysInMonth(yyyymm: string): number {
  const [y, m] = yyyymm.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function previousMonth(yyyymm: string): string {
  const [y, m] = yyyymm.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * The Top-ups tile's line for a month: "Card top-up, Dec 1", "Auto top-up,
 * Dec 1" or "3 top-ups, last Dec 9"; null when no top-up landed that month
 * (or the payments aren't read yet). A month is UTC, as the statements count.
 */
export function topupNote(payments: Payment[] | null | undefined, month: string): string | null {
  const ins = (payments ?? []).filter(
    (p) => p.kind.startsWith('topup_') && p.status === 'succeeded' && p.created_at.slice(0, 7) === month,
  );
  if (!ins.length) return null;
  const last = ins.reduce((a, b) => (a.created_at > b.created_at ? a : b));
  const day = new Date(last.created_at).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  if (ins.length > 1) return `${ins.length} top-ups, last ${day}`;
  return `${last.kind === 'topup_auto' ? 'Auto' : 'Card'} top-up, ${day}`;
}

// ── Transactions (payment-service) ──────────────────────────────────────────
/** planck → CERE (10^10 planck to the CERE). */
export const cereOf = (planck: string | null | undefined): number => (planck ? Number(planck) / 1e10 : 0);

/** "11:40", UTC (as the months are counted). */
const hm = (d: Date) => d.toISOString().slice(11, 16);

export interface TransactionRow {
  key: string;
  /** "Dec 2, 11:40" (UTC). */
  when: string;
  label: 'Top-up' | 'Charge';
  tone: 'success' | 'neutral';
  /** "+$10.00", "−$0.42", or "−12.5 CERE" for a charge only on CERE deposited directly. */
  amount: string;
  /** Money in (a top-up): shown in the success colour. */
  credit: boolean;
  /** "Card •••• 4242", "Usage 11:20–11:40". */
  details: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localHm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const localDay = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** "Usage 19:00–20:00" (local time; dates when the days differ), or "Charged by the network" when the window is unknown. */
export function usageText(t: Pick<Transaction, 'usage_from' | 'usage_to'>): string {
  if (!t.usage_from || !t.usage_to) return 'Charged by the network';
  const from = new Date(t.usage_from);
  const to = new Date(t.usage_to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 'Charged by the network';
  if (from.toDateString() === to.toDateString()) return `Usage ${localHm(from)}–${localHm(to)}`;
  return `Usage ${localDay(from)} ${localHm(from)} – ${localDay(to)} ${localHm(to)}`;
}

/** One transaction as the Transactions table shows it (board dv_13_bill). */
export function transactionRow(t: Transaction, index = 0): TransactionRow {
  const at = new Date(t.at);
  const when = `${shortDate(at)}, ${hm(at)}`;
  const usd = t.usd_micros != null ? t.usd_micros / 1e6 : t.usd_cents / 100;
  if (t.type === 'topup') {
    const status = t.status && t.status !== 'succeeded' ? ` · ${t.status}` : '';
    return {
      key: t.payment_id ?? `topup:${t.at}:${index}`,
      when,
      label: 'Top-up',
      tone: 'success',
      amount: `+${usdExact(usd)}`,
      credit: true,
      details: `${t.card_last4 ? `Card •••• ${t.card_last4}` : 'Card top-up'}${status}`,
    };
  }
  const cere = cereOf(t.direct_planck);
  // The service's top-ups are dollars; CERE deposited directly stays in CERE (no rate here).
  const onlyCere = usd === 0 && cere > 0;
  const extra = onlyCere ? '' : cere > 0 ? ` · and ${num(cere, 2)} CERE` : '';
  return {
    key: `charge:${t.at}:${index}`,
    when,
    label: 'Charge',
    tone: 'neutral',
    amount: onlyCere ? `−${num(cere, 2)} CERE` : usdExact(-usd),
    credit: false,
    details: `${usageText(t)}${extra}`,
  };
}

/** The transactions as CSV, for "Download CSV". Amounts are signed: a charge is negative. */
export function transactionsToCsv(transactions: Transaction[] | null | undefined): string {
  const header = ['Date (UTC)', 'Type', 'Amount (USD)', 'CERE deposited directly', 'Card', 'Status', 'Payment ID'];
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = (transactions ?? []).map((t) =>
    [
      t.at,
      t.type === 'topup' ? 'Top-up' : 'Charge',
      ((t.type === 'topup' ? 1 : -1) * (t.usd_micros != null ? t.usd_micros / 1e6 : t.usd_cents / 100))
        .toFixed(6)
        .replace(/0{1,4}$/, ''),
      t.type === 'charge' && t.direct_planck ? String(-cereOf(t.direct_planck)) : '',
      t.card_last4 ?? '',
      t.status ?? '',
      t.payment_id ?? '',
    ].map((c) => esc(String(c))),
  );
  return [header.map(esc), ...rows].map((r) => r.join(',')).join('\n');
}
