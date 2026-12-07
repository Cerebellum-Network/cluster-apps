import { Box, Typography, Stack, Button, LoadingButton, IconButton, Alert } from '@cluster-apps/ui';
import { Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import { Close, LockOutlined } from '@mui/icons-material';
import { useEffect, useRef, useState } from 'react';

import { PlanCard } from '~/components/PlanCard';
import { DDC_CLUSTER_NAME } from '~/constants';
import { ApiError, newIdempotencyKey, type Account } from '~/billing/api';
import { savePlanCheckout, type PlanMark } from '~/billing/checkout';
import { money } from '~/billing/format';
import {
  termsInForce,
  byFee,
  dayLabel,
  feeText,
  isPaid,
  nextPeriod,
  planChangeError,
  restOfMonth,
  restOfMonthLabel,
  type CustomPlan,
  type Plan,
  type Trials,
} from '~/billing/plans';
import { usePaymentApi } from '~/billing/useBilling';
import { planRows } from '~/billing/welcome';
import { color, text } from '~/theme/tokens';

/**
 * Change plan (mockup board 12): the same plan cards as the public page, the
 * account's plan marked. A paid plan goes through a confirm step with what is
 * paid today (board 02: the rest of this month, prorated, then the fee on the
 * 1st) and on to Stripe Checkout; the plan starts once Stripe reports it paid.
 * A free plan from a paid one starts on the 1st; the paid plan stays until then.
 * A move down goes through a confirm step too, saying what the account has
 * from when. A move up whose payment the bank wants confirmed (3-D Secure)
 * sends the developer to Stripe's page for it; the plan moves once it is paid.
 * A plan agreed one to one (Custom) is "Talk to us", to the address the
 * cluster sets on its Plans page; with none set, it isn't shown. An account
 * on a plan off the catalogue (retired, or set for it) sees it by its name.
 */
export function ChangePlanDialog({
  open,
  account,
  profile,
  plans,
  plansError,
  onRetryPlans,
  custom,
  trials,
  initialPlan,
  onClose,
  onChanged,
  onConfirming,
}: {
  open: boolean;
  /** Lowercase-hex, no 0x. */
  account: string;
  profile: Account | null;
  /** The public plans; null while loading or after a failed load. */
  plans: Plan[] | null;
  /** The plans failed to load. */
  plansError: string | null;
  onRetryPlans: () => void;
  /** The plans agreed one to one with a "Talk to us" address. */
  custom: CustomPlan[] | null;
  /** The credits to try the cluster gives, for the free plan's card. */
  trials: Trials | null;
  /** A plan chosen before (the sign-in page): its confirm step opens at once. */
  initialPlan?: string | null;
  onClose: () => void;
  /** After a move that needs no payment, so the page reloads the account. */
  onChanged: (message: string) => void;
  /** The developer went to confirm a move up's payment with their bank; the page waits for the plan. */
  onConfirming: (plan: PlanMark) => void;
}) {
  const api = usePaymentApi();
  const [confirm, setConfirm] = useState<Plan | null>(null);
  // A move down's confirm step: what the account has from when.
  const [down, setDown] = useState<Plan | null>(null);
  // A move up the bank wants confirmed: Stripe's page for it.
  const [bankUrl, setBankUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One key per target plan, held across retries and reopenings, so a retry
  // cannot open a second Checkout or schedule twice.
  const keys = useRef(new Map<string, string>());
  const keyFor = (plan: string) => {
    if (!keys.current.has(plan)) keys.current.set(plan, newIdempotencyKey());
    return keys.current.get(plan)!;
  };

  const current = profile?.plan ?? null;
  const pending =
    profile?.plan_ends_at && profile.next_plan ? { plan: profile.next_plan, at: profile.plan_ends_at } : null;
  const sorted = plans ? byFee(plans) : [];
  // The terms it pays on now (its own version, which may be older than the
  // catalogue's): a move up is charged the difference from these.
  const currentPlan = termsInForce(profile, plans);
  const listed = sorted.some((p) => p.id === current);
  // Paid by card: its subscription moves, no Checkout. A plan the cluster set
  // has no card, so a paid plan from it starts through Checkout.
  const fromPaid = profile?.plan_paid_by_card ?? (currentPlan != null && isPaid(currentPlan));
  const now = new Date();

  const close = () => {
    if (busy) return;
    setConfirm(null);
    setDown(null);
    setBankUrl(null);
    setError(null);
    onClose();
  };

  // A plan chosen on the sign-in page: straight to its confirm step, once.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      opened.current = null;
      return;
    }
    if (!initialPlan || !plans || opened.current === initialPlan) return;
    opened.current = initialPlan;
    const p = plans.find((x) => x.id === initialPlan);
    if (p && p.id !== current && !p.sold_out && isPaid(p) && (!fromPaid || p.fee_cents > (currentPlan?.fee_cents ?? 0)))
      setConfirm(p);
  }, [open, initialPlan, plans, current, fromPaid, currentPlan]);

  const change = async (p: Plan) => {
    setBusy(p.id);
    setError(null);
    try {
      const out = await api.changePlan(account, p.id, keyFor(p.id));
      if (out.checkout_url && fromPaid) {
        // The bank wants this move's payment confirmed: Stripe's page for it,
        // opened by the developer; the plan is unchanged until it is paid.
        // The key stays, so asking again returns the same payment.
        setBusy(null);
        setBankUrl(out.checkout_url);
        return;
      }
      keys.current.delete(p.id);
      if (out.checkout_url) {
        // Stripe returns to payment-service's STRIPE_SUCCESS_URL (/billing?checkout=success).
        savePlanCheckout({ id: p.id, name: p.name });
        window.location.assign(out.checkout_url);
        return;
      }
      setBusy(null);
      setConfirm(null);
      setDown(null);
      onChanged(
        out.next_plan && out.next_at
          ? `You move to ${sorted.find((x) => x.id === out.next_plan)?.name ?? out.next_plan} on ${dayLabel(out.next_at)}. Until then your plan stays as it is.`
          : out.plan === current
            ? `You stay on ${p.name}.`
            : `You are on ${p.name} now.`,
      );
    } catch (e) {
      setBusy(null);
      // The service's code, never its own text.
      setError(planChangeError(e instanceof ApiError ? e.code : null));
    }
  };

  const action = (p: Plan) => {
    if (p.id === current) {
      // A move scheduled away from this plan can be taken back.
      return pending ? (
        <LoadingButton variant="outlined" color="secondary" fullWidth loading={busy === p.id} onClick={() => change(p)}>
          {`Keep ${p.name}`}
        </LoadingButton>
      ) : (
        <Button variant="outlined" color="secondary" fullWidth disabled>
          Your plan
        </Button>
      );
    }
    if (pending?.plan === p.id) {
      return (
        <Button variant="outlined" color="secondary" fullWidth disabled>
          {`From ${dayLabel(pending.at)}`}
        </Button>
      );
    }
    if (p.sold_out) {
      return (
        <Button variant="outlined" color="secondary" fullWidth disabled>
          Sold out
        </Button>
      );
    }
    // A dearer plan goes through the confirm step (its Checkout, or the
    // difference charged to the card on file); a cheaper one through the step
    // that says what the account has from when.
    if (isPaid(p) && (!fromPaid || p.fee_cents > (currentPlan?.fee_cents ?? 0))) {
      return (
        <Button variant="contained" fullWidth disabled={!!busy} onClick={() => setConfirm(p)}>
          {`Choose ${p.name}`}
        </Button>
      );
    }
    return (
      <Button variant="outlined" color="secondary" fullWidth disabled={!!busy} onClick={() => setDown(p)}>
        {`Switch to ${p.name}`}
      </Button>
    );
  };

  const card = (p: Plan) => (
    <PlanCard
      key={p.id}
      plan={p}
      mine={p.id === current}
      rows={planRows(p, trials, !!profile?.card)}
      action={action(p)}
    />
  );

  const agreed = custom ?? [];
  const customCard = (c: CustomPlan) => (
    <Stack
      key={c.id}
      gap="8px"
      sx={{
        flex: 0.8,
        minWidth: 0,
        padding: '20px 24px',
        borderRadius: '16px',
        backgroundColor: color.primaryTint,
        ...(c.id === current && { border: `2px solid ${color.primary}`, padding: '18px 22px' }),
      }}
    >
      <Stack direction="row" flexWrap="wrap" alignItems="baseline" justifyContent="space-between" columnGap="12px">
        <Typography sx={{ fontSize: 20, fontWeight: 700 }}>{c.name}</Typography>
        <Typography sx={{ fontSize: 15, fontWeight: 500, color: color.textSecondary }}>
          price agreed with you
        </Typography>
      </Stack>
      <Typography sx={{ ...text.secondary, fontSize: 14, margin: '-4px 0 4px' }}>
        More than Pro, with limits set for you.
      </Typography>
      <Typography sx={{ fontSize: 15, lineHeight: '22px', color: color.textSecondary, flex: 1 }}>
        {`Higher limits on inference, sandboxes, storage and delivery, agreed with the ${DDC_CLUSTER_NAME} team at ${c.contact}.`}
      </Typography>
      <Box sx={{ paddingTop: '8px' }}>
        {c.id === current ? (
          <Button variant="outlined" color="secondary" fullWidth disabled>
            Your plan
          </Button>
        ) : (
          <Button variant="outlined" color="secondary" fullWidth href={`mailto:${c.contact}`}>
            Talk to us
          </Button>
        )}
      </Box>
    </Stack>
  );
  // A plan off the catalogue and not offered as Custom (retired, or set for
  // this account): marked as theirs, by its name and what it gives, with no
  // price claim (a fee agreed one to one is not the console's to state).
  const ownCard =
    current != null && !listed && !agreed.some((c) => c.id === current) ? (
      <Stack
        key="own"
        gap="8px"
        sx={{ flex: 1, minWidth: 0, padding: '19px 23px', borderRadius: '16px', border: `2px solid ${color.primary}` }}
      >
        <Typography sx={{ fontSize: 20, fontWeight: 700 }}>Your plan</Typography>
        <Typography sx={{ ...text.secondary, fontSize: 14 }}>{currentPlan?.name ?? current}</Typography>
        <Stack>
          {(currentPlan ? planRows(currentPlan, null) : []).map((r) => (
            <Stack
              key={r.label}
              direction="row"
              justifyContent="space-between"
              gap="12px"
              sx={{ padding: '7px 0', borderTop: `1px solid ${color.border}`, fontSize: 15 }}
            >
              <Box sx={{ color: color.textSecondary }}>{r.label}</Box>
              <Box sx={{ fontWeight: 500 }}>{r.value}</Box>
            </Stack>
          ))}
        </Stack>
      </Stack>
    ) : null;
  const customCards = [...(ownCard ? [ownCard] : []), ...agreed.map(customCard)];
  // A move down: from the period's end when the plan is paid by card, else now.
  const downAt = fromPaid ? dayLabel(nextPeriod(now)) : null;

  // From a paid plan only the difference is due now, and only the included
  // use the new plan adds.
  const base = fromPaid && currentPlan ? currentPlan : null;
  const todayFee = confirm ? restOfMonth(confirm.fee_cents - (base?.fee_cents ?? 0), now) : 0;
  const todayIncluded = confirm
    ? restOfMonth(Math.max(confirm.included_cents - (base?.included_cents ?? 0), 0), now)
    : 0;

  return (
    <Dialog open={open} onClose={close} maxWidth={down ? 'xs' : confirm ? 'md' : 'lg'} fullWidth>
      <DialogTitle sx={{ paddingBottom: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          {confirm
            ? base
              ? `Move to ${confirm.name}`
              : `Start ${confirm.name}`
            : down
              ? `Move to ${down.name}`
              : 'Change plan'}
          <IconButton size="small" aria-label="Close" onClick={close}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent>
        {confirm ? (
          <Stack direction={{ xs: 'column', md: 'row' }} gap="24px">
            {/* The plan and its limits, as the checkout board (dv_03) shows them. */}
            <Stack
              gap="4px"
              sx={{
                width: { md: 300 },
                flex: 'none',
                backgroundColor: '#20235E',
                color: '#fff',
                borderRadius: '18px',
                padding: '24px',
              }}
            >
              <Typography sx={{ fontSize: 14, color: 'rgba(255,255,255,0.7)' }}>Your plan</Typography>
              <Typography sx={{ fontSize: 26, lineHeight: '32px', fontWeight: 700, letterSpacing: '-0.02em' }}>
                {`${confirm.name}, ${feeText(confirm)}`}
              </Typography>
              {planRows(confirm, null, true).map((r) => (
                <Stack
                  key={r.label}
                  direction="row"
                  justifyContent="space-between"
                  gap="12px"
                  sx={{ padding: '8px 0', borderTop: '1px solid rgba(255,255,255,0.14)', fontSize: 14 }}
                >
                  <Box sx={{ color: 'rgba(255,255,255,0.7)' }}>{r.label}</Box>
                  <Box sx={{ fontWeight: 500, textAlign: 'right' }}>{r.value}</Box>
                </Stack>
              ))}
            </Stack>
            <Stack spacing="14px" sx={{ flex: 1, minWidth: 0 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="baseline">
                <Typography sx={text.body}>
                  {base
                    ? `${confirm.name} instead of ${base.name} for ${restOfMonthLabel(now)}, today`
                    : `${confirm.name} for ${restOfMonthLabel(now)}, today`}
                </Typography>
                <Typography sx={text.value}>{money(todayFee / 100)}</Typography>
              </Stack>
              <Stack direction="row" justifyContent="space-between" alignItems="baseline">
                <Typography sx={text.secondary}>Then on the 1st of each month</Typography>
                <Typography sx={text.secondary}>{money(confirm.fee_cents / 100)}</Typography>
              </Stack>
              {todayIncluded > 0 && (
                <Typography sx={text.secondary}>
                  {base
                    ? `${confirm.name} adds ${money(todayIncluded / 100)} of use for the rest of this month, added to your balance once the difference is paid.`
                    : `${confirm.name} includes ${money(todayIncluded / 100)} of use for the rest of this month, added to your balance once the fee is paid.`}
                </Typography>
              )}
              <Stack direction="row" spacing={1} alignItems="center">
                <LockOutlined sx={{ fontSize: 16, color: color.textSecondary }} />
                <Typography sx={text.secondary}>
                  {base
                    ? 'Charged now to the card your plan uses. Stripe works out the exact difference. If the card is declined, your plan stays as it is.'
                    : 'You enter your card on Stripe; it is kept for the monthly fee. Stripe works out the exact first amount.'}
                </Typography>
              </Stack>
              {bankUrl && (
                <Alert severity="info">
                  Your bank wants to confirm this payment. Confirm it on Stripe’s page; your plan moves to{' '}
                  {confirm.name} once it is paid, and stays as it is until then.
                </Alert>
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          </Stack>
        ) : down ? (
          <Stack spacing="14px">
            <Typography sx={text.body}>
              {downAt
                ? `You keep ${currentPlan?.name ?? 'your plan'} until ${downAt}. From then you are on ${down.name}:`
                : `From now you are on ${down.name}:`}
            </Typography>
            <Stack spacing="4px">
              {(planRows(down, null).length
                ? planRows(down, null).map((r) => `${r.label}: ${r.value}`)
                : ['No use included']
              ).map((l) => (
                <Typography key={l} sx={text.secondary}>
                  {l}
                </Typography>
              ))}
            </Stack>
            {currentPlan && currentPlan.included_cents > down.included_cents && (
              <Typography sx={text.secondary}>
                {`The ${money(currentPlan.included_cents / 100)} of use ${currentPlan.name} includes a month stops${downAt ? ` on ${downAt}` : ''}.`}
              </Typography>
            )}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        ) : (
          <Stack spacing="16px">
            {(!plans && plansError) || (plans && sorted.length + customCards.length === 0) ? (
              // A failed load, or a catalogue with nothing in it: never an endless
              // "Loading plans…" or an empty grid.
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={onRetryPlans}>
                    Retry
                  </Button>
                }
              >
                Plans aren’t available right now.
              </Alert>
            ) : !plans ? (
              <Typography sx={text.secondary}>Loading plans…</Typography>
            ) : (
              <Stack direction={{ xs: 'column', md: 'row' }} gap="20px" alignItems="stretch">
                {sorted.map(card)}
                {customCards}
              </Stack>
            )}
            <Typography sx={text.secondary}>
              Moving up starts today, and the fee for the rest of the month goes on your card. Moving to Free starts on
              the 1st. On every plan you pay for what you use.
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        )}
      </DialogContent>
      {confirm && (
        <DialogActions sx={{ padding: '8px 24px 20px' }}>
          <Button
            variant="outlined"
            color="secondary"
            onClick={() => {
              setConfirm(null);
              setBankUrl(null);
              setError(null);
            }}
            disabled={!!busy}
          >
            Back
          </Button>
          {bankUrl ? (
            <Button
              variant="contained"
              href={bankUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                const p = { id: confirm.id, name: confirm.name };
                setConfirm(null);
                setBankUrl(null);
                onConfirming(p);
              }}
            >
              Confirm with your bank
            </Button>
          ) : (
            <LoadingButton variant="contained" loading={busy === confirm.id} onClick={() => change(confirm)}>
              {base
                ? `Pay ${money(todayFee / 100)} and move to ${confirm.name}`
                : `Pay ${money(todayFee / 100)} and start ${confirm.name}`}
            </LoadingButton>
          )}
        </DialogActions>
      )}
      {down && (
        <DialogActions sx={{ padding: '8px 24px 20px' }}>
          <Button
            variant="outlined"
            color="secondary"
            onClick={() => {
              setDown(null);
              setError(null);
            }}
            disabled={!!busy}
          >
            Back
          </Button>
          <LoadingButton variant="contained" loading={busy === down.id} onClick={() => change(down)}>
            {downAt ? `Move to ${down.name} on ${downAt}` : `Move to ${down.name}`}
          </LoadingButton>
        </DialogActions>
      )}
    </Dialog>
  );
}
