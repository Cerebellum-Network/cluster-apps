import { Box, Typography, Stack, Button, IconButton, Alert } from '@cluster-apps/ui';
import { Dialog, DialogTitle, DialogContent } from '@mui/material';
import { Close } from '@mui/icons-material';
import { observer } from 'mobx-react-lite';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useAccount } from '~/hooks';
import { PageHeader, Section } from '~/components';
import { text } from '~/theme/tokens';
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
import { cereOf } from '~/billing/model';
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
import { ComputeProvider } from '~/compute/ComputeProvider';
import { BillingPayments } from './BillingPayments';
import { BillingMonths } from './BillingMonths';
import { BillingTransactions } from './BillingTransactions';
import { ReplaceCardDialog } from './ReplaceCardDialog';
import { sandboxLimit } from '~/billing/welcome';
import { PlansTab } from './PlansTab';
import { Tabs } from '../Sandboxes/components/bits';

type BillingTab = 'overview' | 'plans';
/** `?tab=plans`, or a plan asked for (`?plan=1`, `?plan=<id>`): Plans; anything else: Overview. */
const billingTab = (q: URLSearchParams): BillingTab =>
  q.get('tab') === 'plans' || q.has('plan') ? 'plans' : 'overview';

/**
 * Billing (mockup board dv_13_bill), two tabs. Overview: balance, plan and
 * payment method on top (the balance once, never per month), then the months,
 * the open one expanded with Used, Charged and Top-ups and what was used, then
 * Transactions. Plans (`?tab=plans`): the plan cards, their actions and a
 * comparison (PlansTab).
 * Data: payment-service (account, balance, statements, payments, transactions) and, for the
 * live "Used", the inference and compute gateways' meters (BillingMonths).
 */
const Billing = () => {
  const account = useAccount();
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
  // `?plan=<id>` (the sign-in page's Choose): the Plans tab opens on that plan's confirm step.
  const [initialPlan, setInitialPlan] = useState<string | null>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);

  // The account menu and the low-balance alert deep-link to `/billing?add=1` to
  // open the Add funds dialog directly (#190 review: one dialog, opened from
  // Billing, the account menu and the low-balance warning).
  const [searchParams, setSearchParams] = useSearchParams();
  // Two tabs: Overview (no param) and Plans (`?tab=plans`). The older
  // `?plan=1` and `?plan=<id>` land on Plans too; the URL is rewritten to
  // `?tab=plans`, so a reload never reopens a confirm step.
  const tab = billingTab(searchParams);
  const setTab = (t: BillingTab) => {
    if (t === 'plans') searchParams.set('tab', 'plans');
    else searchParams.delete('tab');
    setSearchParams(searchParams, { replace: true });
  };
  useEffect(() => {
    if (searchParams.get('add') === '1') setAddOpen(true);
    const plan = searchParams.get('plan');
    if (plan) {
      setInitialPlan(plan === '1' ? null : plan);
      searchParams.delete('plan');
      searchParams.set('tab', 'plans');
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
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
  // key — and cleared by the dialog only on a definite outcome.
  const idemRef = useRef<{ cents: number; newCard: boolean; key: string } | null>(null);
  const idemKeyFor = (amt: number, newCard: boolean): string => {
    const cents = toCents(amt);
    if (!idemRef.current || idemRef.current.cents !== cents || idemRef.current.newCard !== newCard) {
      idemRef.current = { cents, newCard, key: newIdempotencyKey() };
    }
    return idemRef.current.key;
  };
  const clearIdem = () => {
    idemRef.current = null;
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
  const [cardOpen, setCardOpen] = useState(false);
  // Home's credit strip deep-links to `/billing?card=1`: Add card opens directly
  // (Stripe in setup mode, nothing charged), and the card brings the trial credit.
  useEffect(() => {
    if (searchParams.get('card') === '1') setCardOpen(true);
  }, [searchParams]);
  const closeCard = () => {
    setCardOpen(false);
    if (searchParams.has('card')) {
      searchParams.delete('card');
      setSearchParams(searchParams, { replace: true });
    }
  };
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

  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const bal = profile.data ? balanceUsd(profile.data) : null;
  // A registered account whose balance the service couldn't read from the chain: say so, never $0.
  const balanceError = profile.data && bal == null ? 'The balance is unavailable right now.' : null;
  const direct = cereOf(profile.data?.balance?.direct_planck);
  // How long the balance lasts at this month's use, as the open month's statement estimates it.
  const runwayDays = statements.data?.find((s) => s.status === 'open')?.estimate?.runway_days;
  const runwayText =
    bal != null && bal > 0 && runwayDays != null && runwayDays >= 0
      ? `${runway(runwayDays, 1).text} at this month’s use`
      : null;

  const card = profile.data?.card ?? null;
  const plan = planState(profile.data ?? null, plans.data, card, new Date());
  const mine = accountPlan(profile.data, plans.data);
  const sandboxes = mine ? sandboxLimit(mine.limits) : null;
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

      <Tabs<BillingTab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'plans', label: 'Plans' },
        ]}
      />

      {(profile.error || balanceError) && (
        <Typography color="error" variant="body2">
          {profile.error ?? balanceError}
        </Typography>
      )}

      {registration.refused && <Alert severity="warning">{registration.refused}</Alert>}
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

      {/* The actions follow the account's plan: none until it has loaded. */}
      {tab === 'plans' && pubkey && !profile.data && profile.loading && (
        <Typography sx={text.secondary}>Loading…</Typography>
      )}
      {tab === 'plans' && pubkey && profile.data && (
        <PlansTab
          account={pubkey}
          profile={profile.data ?? null}
          plans={plans.data}
          plansError={plans.error}
          onRetryPlans={plans.reload}
          custom={plans.custom}
          trials={plans.trials}
          initialPlan={initialPlan}
          onInitialPlanUsed={() => setInitialPlan(null)}
          onChanged={(msg) => {
            setPlanNote(msg);
            notifyProfileChanged();
          }}
          onConfirming={(p) => setPlanWait({ ...p, via: 'bank', phase: 'waiting' })}
        />
      )}

      {/* Balance / Plan / Payment method: equal-height cards, one title style,
          the action pinned to the bottom so the three line up. */}
      {tab === 'overview' && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(3, minmax(0, 1fr))' },
            gap: '20px',
          }}
        >
          <Section title="Balance" fill>
            <Typography sx={{ ...text.amount, fontVariantNumeric: 'tabular-nums' }}>{usdExact(bal)}</Typography>
            {topUp?.phase === 'adding' && (
              <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{topUpAdding(topUp.cents)}</Typography>
            )}
            {direct > 0 && (
              <Typography
                sx={{ ...text.secondary, marginTop: '4px' }}
              >{`${num(direct, 2)} CERE topped up directly`}</Typography>
            )}
            <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{runwayText ?? autoStatus}</Typography>
            <Stack direction="row" alignItems="center" spacing={1.5} sx={{ marginTop: 'auto', paddingTop: '16px' }}>
              <Button variant="outlined" color="secondary" size="small" onClick={() => setAddOpen(true)}>
                Add funds
              </Button>
              {runwayText && <Typography sx={text.secondary}>{autoStatus}</Typography>}
            </Stack>
          </Section>
          <Section title="Plan" fill>
            <Typography sx={text.value}>{plan ? plan.name : profile.loading ? 'Loading…' : '—'}</Typography>
            {plan?.fee && <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{plan.fee}</Typography>}
            {sandboxes && (
              <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{`Sandboxes: ${sandboxes}`}</Typography>
            )}
            {plan?.detail && (
              <Typography
                sx={{
                  ...text.secondary,
                  marginTop: '4px',
                  color: plan.tone === 'warning' ? 'warning.main' : undefined,
                }}
              >
                {plan.detail}
              </Typography>
            )}
            <Stack direction="row" spacing={1.5} sx={{ marginTop: 'auto', paddingTop: '16px' }}>
              <Button variant="outlined" color="secondary" size="small" onClick={() => setTab('plans')}>
                Change plan
              </Button>
              {/* The fee failed: replacing the card is what the developer can do. */}
              {plan?.replaceCard && (
                <Button
                  variant="outlined"
                  color="warning"
                  size="small"
                  disabled={!pubkey}
                  onClick={() => setCardOpen(true)}
                >
                  Replace card
                </Button>
              )}
            </Stack>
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
                <Button
                  variant="outlined"
                  color="secondary"
                  size="small"
                  disabled={!pubkey}
                  onClick={() => setCardOpen(true)}
                >
                  {card ? 'Replace card' : 'Add card'}
                </Button>
              </Box>
            )}
          </Section>
        </Box>
      )}

      {/* Add funds dialog (mockup board 11). Opened from the balance card; the
          account menu and the low-balance alert deep-link to it (?add=1). */}
      <Dialog open={addOpen && !!pubkey} onClose={closeAdd} maxWidth="md" fullWidth>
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

      {pubkey && <ReplaceCardDialog open={cardOpen} account={pubkey} card={card} onClose={closeCard} />}

      {tab === 'overview' && (
        <>
          {/* The months: Used (live, from the gateways), Charged and Top-ups (statements). */}
          <ComputeProvider>
            <BillingMonths statements={statements} payments={payments.data} prices={prices} nameOf={nameOf} />
          </ComputeProvider>

          {/* Transactions: top-ups and charges, from payment-service's /transactions. */}
          <BillingTransactions reloadSignal={txReload} nameOf={nameOf} />
        </>
      )}
    </Stack>
  );
};

export default observer(Billing);
