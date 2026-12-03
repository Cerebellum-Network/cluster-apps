import { Box, Typography, Stack, Button, LoadingButton, IconButton, Alert } from '@cluster-apps/ui';
import { Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import { Close, LockOutlined } from '@mui/icons-material';
import { useRef, useState } from 'react';

import { Pill } from '~/components';
import { newIdempotencyKey, type Account } from '~/billing/api';
import { savePlanCheckout } from '~/billing/checkout';
import { money } from '~/billing/format';
import {
  byFee,
  dayLabel,
  isPaid,
  planLines,
  restOfMonth,
  restOfMonthLabel,
  type CustomPlan,
  type Plan,
} from '~/billing/plans';
import { usePaymentApi } from '~/billing/useBilling';
import { color, text } from '~/theme/tokens';

/**
 * Change plan (mockup board 12): the same plan cards as the public page, the
 * account's plan marked. A paid plan goes through a confirm step with what is
 * paid today (board 02: the rest of this month, prorated, then the fee on the
 * 1st) and on to Stripe Checkout; the plan starts once Stripe reports it paid.
 * A free plan from a paid one starts on the 1st; the paid plan stays until then.
 * A plan agreed one to one (Custom) is "Talk to us", to the address the
 * cluster sets on its Plans page; with none set, it isn't shown.
 */
export function ChangePlanDialog({
  open,
  account,
  profile,
  plans,
  custom,
  onClose,
  onChanged,
}: {
  open: boolean;
  /** Lowercase-hex, no 0x. */
  account: string;
  profile: Account | null;
  /** The public plans; null while loading. */
  plans: Plan[] | null;
  /** The plans agreed one to one with a "Talk to us" address. */
  custom: CustomPlan[] | null;
  onClose: () => void;
  /** After a move that needs no payment, so the page reloads the account. */
  onChanged: (message: string) => void;
}) {
  const api = usePaymentApi();
  const [confirm, setConfirm] = useState<Plan | null>(null);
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
  // Moving from a paid plan: its subscription moves, no Checkout.
  const pending =
    profile?.plan_ends_at && profile.next_plan ? { plan: profile.next_plan, at: profile.plan_ends_at } : null;
  const sorted = plans ? byFee(plans) : [];
  const currentPlan = sorted.find((p) => p.id === current) ?? null;
  const fromPaid = currentPlan != null && isPaid(currentPlan);
  const now = new Date();

  const close = () => {
    if (busy) return;
    setConfirm(null);
    setError(null);
    onClose();
  };

  const change = async (p: Plan) => {
    setBusy(p.id);
    setError(null);
    try {
      const out = await api.changePlan(account, p.id, keyFor(p.id));
      keys.current.delete(p.id);
      if (out.checkout_url) {
        // Stripe returns to payment-service's STRIPE_SUCCESS_URL (/billing?checkout=success).
        savePlanCheckout(p.name);
        window.location.assign(out.checkout_url);
        return;
      }
      setBusy(null);
      setConfirm(null);
      onChanged(
        out.next_plan && out.next_at
          ? `You move to ${sorted.find((x) => x.id === out.next_plan)?.name ?? out.next_plan} on ${dayLabel(out.next_at)}. Until then your plan stays as it is.`
          : out.plan === current
            ? `You stay on ${p.name}.`
            : `You are on ${p.name} now.`,
      );
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : String(e));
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
    // difference charged to the card on file); a cheaper paid plan starts on
    // the 1st, like a free one.
    if (isPaid(p) && (!fromPaid || p.fee_cents > (currentPlan?.fee_cents ?? 0))) {
      return (
        <Button variant="contained" fullWidth disabled={!!busy} onClick={() => setConfirm(p)}>
          {`Choose ${p.name}`}
        </Button>
      );
    }
    return (
      <LoadingButton
        variant="outlined"
        color="secondary"
        fullWidth
        loading={busy === p.id}
        disabled={!!busy}
        onClick={() => change(p)}
      >
        {`Switch to ${p.name}`}
      </LoadingButton>
    );
  };

  const card = (p: Plan) => {
    const mine = p.id === current;
    return (
      <Box
        key={p.id}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '20px',
          borderRadius: '12px',
          border: `${mine ? 2 : 1}px solid ${mine ? color.primary : color.border}`,
          backgroundColor: color.surface,
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography sx={text.title}>{p.name}</Typography>
          {mine && <Pill tone="primary">Your plan</Pill>}
        </Stack>
        <Typography sx={text.amount}>
          {money(p.fee_cents / 100)}
          <Typography component="span" sx={{ ...text.secondary, marginLeft: '6px' }}>
            a month
          </Typography>
        </Typography>
        <Stack spacing="6px" sx={{ flex: 1 }}>
          {planLines(p).map((l) => (
            <Typography key={l} sx={text.body}>
              {l}
            </Typography>
          ))}
        </Stack>
        {action(p)}
      </Box>
    );
  };

  const agreed = custom ?? [];
  // On a plan agreed one to one that has no address: still marked as theirs.
  const ownAgreed = current != null && !sorted.some((p) => p.id === current) && !agreed.some((c) => c.id === current);
  const customCard = (c: CustomPlan | null) => (
    <Box
      key={c?.id ?? 'own'}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        padding: '20px',
        borderRadius: '12px',
        border: `1px dashed ${color.border}`,
      }}
    >
      <Typography sx={text.title}>{c?.name ?? 'Custom'}</Typography>
      <Typography sx={text.secondary}>price agreed with you</Typography>
      <Typography sx={{ ...text.body, flex: 1 }}>More than any plan here, with limits set for you.</Typography>
      {!c || c.id === current ? (
        <Button variant="outlined" color="secondary" fullWidth disabled>
          Your plan
        </Button>
      ) : (
        <Button variant="outlined" color="secondary" fullWidth href={`mailto:${c.contact}`}>
          Talk to us
        </Button>
      )}
    </Box>
  );
  const customCards = [...agreed.map(customCard), ...(ownAgreed ? [customCard(null)] : [])];

  // From a paid plan only the difference is due now, and only the included
  // use the new plan adds.
  const base = fromPaid && currentPlan ? currentPlan : null;
  const todayFee = confirm ? restOfMonth(confirm.fee_cents - (base?.fee_cents ?? 0), now) : 0;
  const todayIncluded = confirm
    ? restOfMonth(Math.max(confirm.included_cents - (base?.included_cents ?? 0), 0), now)
    : 0;

  return (
    <Dialog open={open} onClose={close} maxWidth={confirm ? 'xs' : 'lg'} fullWidth>
      <DialogTitle sx={{ paddingBottom: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          {confirm ? (base ? `Move to ${confirm.name}` : `Start ${confirm.name}`) : 'Change plan'}
          <IconButton size="small" aria-label="Close" onClick={close}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent>
        {confirm ? (
          <Stack spacing="14px">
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
            {error && <Alert severity="error">{base ? error : `Couldn't open the payment. ${error}`}</Alert>}
          </Stack>
        ) : (
          <Stack spacing="16px">
            {!plans ? (
              <Typography sx={text.secondary}>Loading plans…</Typography>
            ) : (
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: {
                    xs: 'minmax(0, 1fr)',
                    md: `repeat(${sorted.length + customCards.length}, minmax(0, 1fr))`,
                  },
                  gap: '16px',
                }}
              >
                {sorted.map(card)}
                {customCards}
              </Box>
            )}
            <Typography sx={text.secondary}>
              Moving up starts once the fee, or the difference, for the rest of the month is paid by card. Moving down
              starts on the 1st. On every plan you pay for what you use.
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        )}
      </DialogContent>
      {confirm && (
        <DialogActions sx={{ padding: '8px 24px 20px' }}>
          <Button variant="outlined" color="secondary" onClick={() => setConfirm(null)} disabled={!!busy}>
            Back
          </Button>
          <LoadingButton variant="contained" loading={busy === confirm.id} onClick={() => change(confirm)}>
            {base
              ? `Pay ${money(todayFee / 100)} and move to ${confirm.name}`
              : `Pay ${money(todayFee / 100)} and start ${confirm.name}`}
          </LoadingButton>
        </DialogActions>
      )}
    </Dialog>
  );
}
