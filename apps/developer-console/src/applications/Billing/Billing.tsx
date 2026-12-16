import { Box, Typography, Stack, Button, IconButton, Alert, LoadingButton } from '@cluster-apps/ui';
import { Dialog, DialogTitle, DialogContent, Link, Popover } from '@mui/material';
import { Close } from '@mui/icons-material';
import { observer } from 'mobx-react-lite';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useAccount } from '~/hooks';
import { PageHeader, Section } from '~/components';
import { color, text } from '~/theme/tokens';
import {
  useStatements,
  useProfile,
  usePayments,
  usePrices,
  useEnsureRegistered,
  usePlans,
  notifyProfileChanged,
} from '~/billing/useBilling';
import { money, num, usdExact, brandName, runway } from '~/billing/format';
import { balanceUsd, normalizeAccount, newIdempotencyKey, toCents } from '~/billing/api';
import { dropHeldTopUp, readHeldTopUp } from '~/billing/topUpKey';
import { cereOf } from '~/billing/model';
import { onItsWay, pendingCents } from '~/billing/accountBar';
import {
  cardReturnStatus,
  readCardBefore,
  readCheckoutAmount,
  readPlanCheckout,
  PLAN_POLL_MS,
  PLAN_GIVE_UP_MS,
  PLAN_CONFIRM_GIVE_UP_MS,
  type PlanMark,
  topUpProgress,
  TOPUP_POLL_MS,
  TOPUP_GIVE_UP_MS,
  TOPUP_ADDED_SHOW_MS,
  type PendingTopUp,
  topUpAdding,
  topUpBanner,
} from '~/billing/checkout';
import { accountPlan, planNamer, planState } from '~/billing/plans';
import { isBillingConfigured } from '~/billing/billingConfig';
import { useAddCard } from '~/billing/useAddCard';
import { ComputeProvider } from '~/compute/ComputeProvider';
import { BillingPayments } from './BillingPayments';
import { BillingMonths } from './BillingMonths';
import { BillingTransactions } from './BillingTransactions';
import { planRows, planSummary } from '~/billing/welcome';
import { accountNotices } from '~/billing/notices';
import { ChangePlanDialog } from './ChangePlanDialog';

/**
 * Billing — one page (mockup board dv_13_bill): balance, plan and payment method
 * on top (the balance once, never per month), then the months, the open one
 * expanded with Used, Charged and Top-ups and what was used, then Transactions.
 * Data: payment-service (account, balance, statements, payments, transactions) and, for the
 * live "Used", the inference and compute gateways' meters (BillingMonths).
 */
const Billing = () => {
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const statements = useStatements();
  // One read of the account: balance, card, auto top-up and top-up limits.
  const profile = useProfile();
  const payments = usePayments();
  const prices = usePrices();
  const plans = usePlans();
  const ownTerms = profile.data?.plan_terms ?? null;
  const nameOf = useMemo(() => planNamer(plans.data, plans.custom, ownTerms), [plans.data, plans.custom, ownTerms]);
  // Register the account on first visit so a top-up doesn't fail with
  // not_registered (#190 follow-up); the account reads again once it is registered.
  const registration = useEnsureRegistered(profile);
  const [addOpen, setAddOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  // "What's included": the current plan's rows in a popover, so the card stays one glance.
  const [includedAt, setIncludedAt] = useState<HTMLElement | null>(null);
  // `?plan=<id>` (the sign-in page's Choose): Change plan opens on that plan's confirm step.
  const [initialPlan, setInitialPlan] = useState<string | null>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);

  // The account menu and the low-balance alert deep-link to `/billing?add=1` to
  // open the Add funds dialog directly (#190 review: one dialog, opened from
  // Billing, the account menu and the low-balance warning).
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('add') === '1') setAddOpen(true);
    // The plan badge, the account menu and the Inference plan line open Change plan (?plan=1).
    const plan = searchParams.get('plan');
    if (plan) {
      setPlanOpen(true);
      setInitialPlan(plan === '1' ? null : plan);
    }
  }, [searchParams]);
  const closePlan = () => {
    setPlanOpen(false);
    setInitialPlan(null);
    if (searchParams.has('plan')) {
      searchParams.delete('plan');
      setSearchParams(searchParams, { replace: true });
    }
  };
  const closeAdd = () => {
    setAddOpen(false);
    if (searchParams.has('add')) {
      searchParams.delete('add');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const reloadPayments = () => {
    // Every profile on screen, not only this page's: the header's plan badge
    // follows a plan that starts once its fee is paid.
    notifyProfileChanged();
    payments.reload();
  };

  // A top-up that is paid but not yet on the balance (the CERE deposit takes a
  // few minutes to finalize): poll until the balance rises by the amount.
  const [topUp, setTopUp] = useState<PendingTopUp | null>(null);
  const [txReload, setTxReload] = useState(0);
  const balanceCents = profile.data?.balance ? profile.data.balance.usd_cents : null;
  const startTopUp = (cents: number, base: number | null) => setTopUp({ cents, base, phase: 'adding' });
  const onPaid = (paidCents?: number) => {
    reloadPayments();
    if (paidCents != null) startTopUp(paidCents, balanceCents);
  };
  const adding = topUp?.phase === 'adding';
  useEffect(() => {
    if (!adding) return;
    const reloadAll = () => {
      reloadPayments();
      statements.reload();
      setTxReload((n) => n + 1);
    };
    reloadAll();
    const t = setInterval(reloadAll, TOPUP_POLL_MS);
    const stop = setTimeout(() => {
      clearInterval(t);
      setTopUp((c) => (c && c.phase === 'adding' ? { ...c, phase: 'slow' } : c));
    }, TOPUP_GIVE_UP_MS);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding]);
  // Each read of the balance: remember where it started, and notice when it has risen.
  useEffect(() => {
    if (!topUp || topUp.phase === 'added' || balanceCents == null) return;
    const next = topUpProgress(topUp, balanceCents);
    if (next !== topUp) setTopUp(next);
  }, [topUp, balanceCents]);
  const added = topUp?.phase === 'added';
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setTopUp(null), TOPUP_ADDED_SHOW_MS);
    return () => clearTimeout(t);
  }, [added]);

  // Idempotency key for a top-up, held by the page (not the dialog) so closing
  // and reopening Add funds cannot mint a new key for the same charge and
  // double-charge. Tied to the body — editing the amount or switching to a new
  // card starts a fresh key, since payment-service refuses another body under a
  // key — and cleared by the dialog only on a definite outcome. A saved-card
  // charge left without an answer before a reload is taken up from storage.
  const idemRef = useRef<{ cents: number; newCard: boolean; key: string } | null>(null);
  const idemKeyFor = (amt: number, newCard: boolean): { key: string; repeat: boolean } => {
    const cents = toCents(amt);
    if (!idemRef.current && pubkey) {
      const held = readHeldTopUp(pubkey);
      if (held) idemRef.current = { cents: held.cents, newCard: false, key: held.key };
    }
    const repeat = idemRef.current?.cents === cents && idemRef.current.newCard === newCard;
    if (!idemRef.current || !repeat) idemRef.current = { cents, newCard, key: newIdempotencyKey() };
    return { key: idemRef.current.key, repeat };
  };
  const clearIdem = () => {
    idemRef.current = null;
    if (pubkey) dropHeldTopUp(pubkey);
  };

  // Back from Stripe Checkout the page lands on `/billing?checkout=success` with
  // the Add funds dialog closed, so the page — not the dialog, which is
  // unmounted — shows the confirmation and polls the reload while the webhook
  // lands (#190 review).
  // A plan the page waits for: back from its first fee (Checkout), or a move
  // up whose payment the developer is confirming with their bank in another
  // tab. It starts once Stripe reports it paid, so the account is read until
  // it is on the plan (every 3 s, and when the tab comes back into view).
  const [planWait, setPlanWait] = useState<(PlanMark & { via: 'checkout' | 'bank'; phase: 'waiting' | 'slow' }) | null>(
    null,
  );
  // Back from Replace card: the card on file before Stripe (see checkout.ts), until dismissed.
  const [cardReturn, setCardReturn] = useState<{ before: string | null } | null>(null);
  const [pollDone, setPollDone] = useState(false);
  // Add card / Replace card go straight to Stripe's card page (setup mode,
  // nothing charged unless a plan fee is overdue); `cardFrom` names the button
  // that spins meanwhile. Both buttons show addCard.notice beside them.
  const addCard = useAddCard();
  const [cardFrom, setCardFrom] = useState<'plan' | 'method' | null>(null);
  const startCard = (from: 'plan' | 'method') => {
    setCardFrom(from);
    return addCard.start(profile.data?.card ?? null, { noticeShown: true });
  };
  // `/billing?card=1` (a deep link to Add a card) leaves for Stripe as soon as
  // the account has loaded: once, even when StrictMode runs the effect twice.
  // On failure the param goes, so a reload doesn't try again.
  const wantsCard = searchParams.get('card') === '1';
  const accountLoaded = addCard.ready && !!profile.data;
  const cardLinkStarted = useRef(false);
  useEffect(() => {
    if (!wantsCard || !accountLoaded || cardLinkStarted.current) return;
    cardLinkStarted.current = true;
    // Not acknowledged: with an overdue fee (addCard.notice) the link stops here,
    // at the buttons that say the new card pays it.
    setCardFrom('method');
    void addCard.start(profile.data?.card ?? null).then((ok) => {
      if (ok) return;
      cardLinkStarted.current = false;
      setSearchParams(
        (p) => {
          p.delete('card');
          return p;
        },
        { replace: true },
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsCard, accountLoaded]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const result = q.get('checkout');
    if (!result) return;
    if (result === 'card') setCardReturn({ before: readCardBefore() });
    // Any return from Stripe clears both marks, so one left by a Checkout
    // given up (cancelled, or a card saved instead) never names a later
    // payment; only a paid one is acted on (#201 review).
    const mark = readPlanCheckout();
    const amount = readCheckoutAmount();
    const planMark = result === 'success' ? mark : null;
    const paid = planMark ? null : amount;
    if (planMark) setPlanWait({ ...planMark, via: 'checkout', phase: 'waiting' });
    else if (result === 'success') startTopUp(paid != null ? toCents(paid) : 0, null);
    q.delete('checkout');
    const rest = q.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    reloadPayments();
    if (result !== 'card') return;
    const t = setInterval(reloadPayments, 3000);
    const stop = setTimeout(() => {
      clearInterval(t);
      setPollDone(true);
    }, 30_000);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPlan = !!planWait && profile.data?.plan === planWait.id;
  const waitingFor = planWait && !onPlan && planWait.phase === 'waiting' ? planWait : null;
  useEffect(() => {
    if (!waitingFor) return;
    const t = setInterval(notifyProfileChanged, PLAN_POLL_MS);
    const stop = setTimeout(
      () => {
        clearInterval(t);
        setPlanWait((w) => (w && w.id === waitingFor.id ? { ...w, phase: 'slow' } : w));
      },
      waitingFor.via === 'bank' ? PLAN_CONFIRM_GIVE_UP_MS : PLAN_GIVE_UP_MS,
    );
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingFor?.id, waitingFor?.via]);
  // Back to this tab (from Stripe's page): read the account at once.
  const watching = !!planWait && !onPlan;
  useEffect(() => {
    if (!watching) return;
    const onFocus = () => notifyProfileChanged();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [watching]);

  // An overdue plan fee being paid on Stripe's page, in another tab: the account
  // is read until the plan is active again, as for a move the bank confirms.
  const pastDue = profile.data?.plan_status === 'past_due';
  const [feePay, setFeePay] = useState<'waiting' | 'slow' | 'paid' | null>(null);
  useEffect(() => {
    if (feePay !== 'waiting') return;
    const t = setInterval(notifyProfileChanged, PLAN_POLL_MS);
    const stop = setTimeout(() => setFeePay('slow'), PLAN_CONFIRM_GIVE_UP_MS);
    window.addEventListener('focus', notifyProfileChanged);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
      window.removeEventListener('focus', notifyProfileChanged);
    };
  }, [feePay]);
  const planStatus = profile.data?.plan_status;
  useEffect(() => {
    if ((feePay === 'waiting' || feePay === 'slow') && planStatus === 'active') setFeePay('paid');
  }, [feePay, planStatus]);

  // In a build a missing endpoint stays undefined (no silent devnet fallback).
  if (!isBillingConfigured()) {
    return (
      <Stack spacing="20px">
        <PageHeader title="Billing" />
        <Section>
          <Typography variant="subtitle1" marginBottom="4px">
            Billing is unavailable
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Billing isn’t configured for this environment yet. Please check back soon.
          </Typography>
        </Section>
      </Stack>
    );
  }

  const bal = profile.data ? balanceUsd(profile.data) : null;
  // A registered account whose balance the service couldn't read from the chain: say so, never $0.
  const balanceError = profile.data && bal == null ? 'The balance is unavailable right now.' : null;
  const direct = cereOf(profile.data?.balance?.direct_planck);
  // A credit or top-up whose deposit is under way (the app shell reads it again until it lands).
  const landing = pendingCents(payments.data);
  // How long the balance lasts at this month's use, as the open month's statement estimates it.
  const runwayDays = statements.data?.find((s) => s.status === 'open')?.estimate?.runway_days;
  const runwayText =
    bal != null && bal > 0 && runwayDays != null && runwayDays >= 0
      ? `${runway(runwayDays, 1).text} at this month’s use`
      : null;

  const card = profile.data?.card ?? null;
  const plan = planState(profile.data ?? null, plans.data, card, new Date());
  const mine = accountPlan(profile.data, plans.data);
  const summary = mine ? planSummary(mine) : null;
  const included = mine ? planRows(mine, plans.trials, !!card) : [];
  const notices = accountNotices(profile.data ?? null);
  // The service refuses top-ups, plan changes and new cards of a suspended account.
  const suspended = profile.data?.status === 'suspended';
  // The new card shows only once the PSP webhook lands: "saving" until the profile has it.
  const cardStatus = cardReturn && cardReturnStatus(cardReturn.before, profile.data ? card : undefined, pollDone);
  const auto = card ? (profile.data?.auto_topup ?? null) : null;
  const autoStatus = !auto
    ? 'Auto top-up off'
    : auto.paused
      ? 'Auto top-up paused'
      : `Auto top-up ${money(auto.amount_cents / 100)} below ${money(auto.threshold_cents / 100)}`;

  if (!account.account) {
    return (
      <Stack spacing="20px">
        <PageHeader title="Billing" subtitle="US dollars" />
        <Section>
          <Typography color="text.secondary">Sign in to view your billing.</Typography>
        </Section>
      </Stack>
    );
  }

  return (
    <Stack spacing="20px">
      <PageHeader title="Billing" subtitle="US dollars" />

      {(profile.error || balanceError) && (
        <Typography color="error" variant="body2">
          {profile.error ?? balanceError}
        </Typography>
      )}

      {registration.refused && <Alert severity="warning">{registration.refused}</Alert>}
      {addCard.error && (
        <Alert severity="error" onClose={addCard.clearError}>
          {addCard.error}
        </Alert>
      )}
      {cardStatus === 'saving' && <Alert severity="info">Card saved, updating…</Alert>}
      {cardStatus === 'updated' && (
        <Alert severity="success" onClose={() => setCardReturn(null)}>
          Card updated. New payments use it.
        </Alert>
      )}
      {cardStatus === 'slow' && (
        <Alert severity="warning" onClose={() => setCardReturn(null)}>
          We’re still saving your card. Refresh in a minute.
        </Alert>
      )}

      {planWait && (
        <Alert
          severity={onPlan ? 'success' : planWait.phase === 'slow' ? 'warning' : 'info'}
          onClose={() => setPlanWait(null)}
        >
          {onPlan
            ? `You are on ${planWait.name}.${(accountPlan(profile.data, plans.data)?.included_cents ?? 0) > 0 ? ' Its included use reaches your balance in a minute or two.' : ''}`
            : planWait.via === 'bank'
              ? planWait.phase === 'slow'
                ? `Your plan moves to ${planWait.name} once your bank confirms the payment on Stripe’s page. Until then it stays as it is; refresh this page once you have confirmed.`
                : `Confirm the payment with your bank on Stripe’s page. Your plan moves to ${planWait.name} once it is paid.`
              : planWait.phase === 'slow'
                ? `${planWait.name} fee paid. Stripe hasn’t told us yet; refresh this page in a minute.`
                : `${planWait.name} fee paid. Your plan changes in a moment.`}
        </Alert>
      )}
      {notices.map((notice) => (
        <Alert key={notice} severity="warning">
          {notice}
        </Alert>
      ))}
      {feePay && (
        <Alert
          severity={feePay === 'paid' ? 'success' : feePay === 'slow' ? 'warning' : 'info'}
          onClose={() => setFeePay(null)}
        >
          {feePay === 'paid'
            ? `Your ${plan?.name ?? 'plan'} fee is paid.`
            : feePay === 'slow'
              ? 'The plan fee isn’t paid yet. Refresh this page once you have paid it on Stripe.'
              : 'Pay the fee on Stripe’s page in the other tab. This page updates once it is paid.'}
        </Alert>
      )}
      {planNote && (
        <Alert severity="success" onClose={() => setPlanNote(null)}>
          {planNote}
        </Alert>
      )}

      {topUp && (
        <Alert
          severity={topUp.phase === 'added' ? 'success' : topUp.phase === 'slow' ? 'warning' : 'info'}
          onClose={topUp.phase === 'adding' ? undefined : () => setTopUp(null)}
        >
          {topUpBanner(topUp)}
        </Alert>
      )}

      {/* Balance / Plan / Payment method: equal-height cards, one title style,
          the action pinned to the bottom so the three line up. */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(3, minmax(0, 1fr))' },
          gap: '20px',
        }}
      >
        <Section title="Balance" fill>
          <Typography sx={{ ...text.amount, fontVariantNumeric: 'tabular-nums' }}>{usdExact(bal)}</Typography>
          {topUp?.phase === 'adding' ? (
            <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{topUpAdding(topUp.cents)}</Typography>
          ) : (
            landing > 0 && <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{onItsWay(landing)}</Typography>
          )}
          {direct > 0 && (
            <Typography
              sx={{ ...text.secondary, marginTop: '4px' }}
            >{`${num(direct, 2)} CERE topped up directly`}</Typography>
          )}
          <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{runwayText ?? autoStatus}</Typography>
          <Stack direction="row" alignItems="center" spacing={1.5} sx={{ marginTop: 'auto', paddingTop: '16px' }}>
            <Button
              variant="outlined"
              color="secondary"
              size="small"
              disabled={suspended}
              onClick={() => setAddOpen(true)}
            >
              Add funds
            </Button>
            {runwayText && <Typography sx={text.secondary}>{autoStatus}</Typography>}
          </Stack>
        </Section>
        <Section title="Plan" fill>
          {/* What the plan is and costs, then what it gives in one line; the
              full list on demand, so the card reads at a glance. */}
          <Typography sx={text.value}>
            {plan ? plan.name : profile.loading ? 'Loading…' : '—'}
            {plan?.fee && (
              <Box component="span" sx={{ fontWeight: 400, color: color.textSecondary }}>{` · ${plan.fee}`}</Box>
            )}
          </Typography>
          {summary && <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{summary}</Typography>}
          {plan?.detail && (
            <Typography
              sx={{ ...text.secondary, marginTop: '4px', color: plan.tone === 'warning' ? 'warning.main' : undefined }}
            >
              {plan.detail}
            </Typography>
          )}
          {included.length > 0 && (
            <Box sx={{ marginTop: '6px' }}>
              <Link
                component="button"
                onClick={(e) => setIncludedAt(e.currentTarget)}
                aria-haspopup="dialog"
                aria-expanded={!!includedAt}
                sx={{ ...text.secondary, color: color.primary, verticalAlign: 'baseline' }}
              >
                What’s included
              </Link>
              <Popover
                open={!!includedAt}
                anchorEl={includedAt}
                onClose={() => setIncludedAt(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                slotProps={{
                  paper: { sx: { width: 320, padding: '6px 16px', marginTop: '6px', borderRadius: '12px' } },
                }}
              >
                {included.map((r, i) => (
                  <Stack
                    key={r.label}
                    direction="row"
                    justifyContent="space-between"
                    alignItems="baseline"
                    spacing={2}
                    sx={{ padding: '8px 0', borderTop: i ? `1px solid ${color.border}` : 'none' }}
                  >
                    <Typography sx={text.secondary}>{r.label}</Typography>
                    <Typography sx={{ ...text.body, fontWeight: 600, textAlign: 'right' }}>{r.value}</Typography>
                  </Stack>
                ))}
              </Popover>
            </Box>
          )}
          <Stack direction="row" spacing={1.5} sx={{ marginTop: 'auto', paddingTop: '16px' }}>
            <Button
              variant="outlined"
              color="secondary"
              size="small"
              disabled={!pubkey || !profile.data || suspended}
              onClick={() => setPlanOpen(true)}
            >
              Change plan
            </Button>
            {/* The fee failed: pay it on Stripe's page; without one, replacing the card is
                what the developer can do (the new card pays the fee, as the notice says). */}
            {plan?.payUrl && (
              <Button
                variant="contained"
                size="small"
                href={plan.payUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setFeePay('waiting')}
              >
                Pay now
              </Button>
            )}
            {plan?.replaceCard && !plan.payUrl && (
              <LoadingButton
                variant="outlined"
                color="warning"
                size="small"
                disabled={!pubkey || addCard.starting || !!addCard.blocked}
                loading={addCard.starting && cardFrom === 'plan'}
                onClick={() => void startCard('plan')}
              >
                Replace card
              </LoadingButton>
            )}
          </Stack>
          {plan?.replaceCard && !plan.payUrl && addCard.notice && (
            <Typography sx={{ ...text.caption, marginTop: '6px' }}>{addCard.notice}</Typography>
          )}
        </Section>
        <Section title="Payment method" fill>
          <Typography sx={text.value}>
            {profile.loading
              ? 'Loading…'
              : card
                ? `${brandName(card.brand)} ···· ${card.last4 ?? '••••'}`
                : 'No card on file'}
          </Typography>
          {card?.exp_month && card.exp_year && (
            <Typography sx={{ ...text.secondary, marginTop: '4px' }}>
              {`Expires ${String(card.exp_month).padStart(2, '0')}/${card.exp_year}`}
            </Typography>
          )}
          {!profile.loading && (
            <Box sx={{ marginTop: 'auto', paddingTop: '16px' }}>
              <LoadingButton
                variant="outlined"
                color="secondary"
                size="small"
                disabled={!pubkey || addCard.starting || !!addCard.blocked}
                loading={addCard.starting && cardFrom === 'method'}
                onClick={() => void startCard('method')}
              >
                {card ? 'Replace card' : 'Add card'}
              </LoadingButton>
              {(addCard.blocked ?? addCard.notice ?? (!card && 'Nothing is charged until you use it.')) && (
                <Typography sx={{ ...text.caption, marginTop: '6px' }}>
                  {addCard.blocked ?? addCard.notice ?? 'Nothing is charged until you use it.'}
                </Typography>
              )}
            </Box>
          )}
        </Section>
      </Box>

      {/* Add funds dialog (mockup board 11). Opened from the balance card; the
          account menu and the low-balance alert deep-link to it (?add=1). */}
      <Dialog open={addOpen && !!pubkey && !suspended} onClose={closeAdd} maxWidth="md" fullWidth>
        <DialogTitle sx={{ paddingBottom: 1 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            Add funds
            <IconButton size="small" aria-label="Close" onClick={closeAdd}>
              <Close sx={{ fontSize: 18 }} />
            </IconButton>
          </Stack>
        </DialogTitle>
        <DialogContent>
          {pubkey && (
            <BillingPayments
              account={pubkey}
              profile={profile.data}
              payments={payments.data}
              balance={bal ?? null}
              onPaid={onPaid}
              onCancel={closeAdd}
              idemKeyFor={idemKeyFor}
              clearIdem={clearIdem}
            />
          )}
        </DialogContent>
      </Dialog>

      {pubkey && (
        <ChangePlanDialog
          open={planOpen && !!profile.data && !suspended}
          account={pubkey}
          profile={profile.data ?? null}
          plans={plans.data}
          plansError={plans.error}
          onRetryPlans={plans.reload}
          custom={plans.custom}
          trials={plans.trials}
          initialPlan={initialPlan}
          onClose={closePlan}
          onChanged={(msg) => {
            closePlan();
            setPlanNote(msg);
            notifyProfileChanged();
          }}
          onConfirming={(p) => {
            closePlan();
            setPlanWait({ ...p, via: 'bank', phase: 'waiting' });
          }}
        />
      )}

      {/* The months: Used (live, from the gateways), Charged and Top-ups (statements). */}
      <ComputeProvider>
        <BillingMonths statements={statements} payments={payments.data} prices={prices} nameOf={nameOf} />
      </ComputeProvider>

      {/* Transactions: top-ups and charges, from payment-service's /transactions. */}
      <BillingTransactions reloadSignal={txReload} nameOf={nameOf} />
    </Stack>
  );
};

export default observer(Billing);
