import { Box, Typography, Stack, Button, IconButton, Alert } from '@cluster-apps/ui';
import { Dialog, DialogTitle, DialogContent } from '@mui/material';
import { Close } from '@mui/icons-material';
import { observer } from 'mobx-react-lite';
import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useAccount } from '~/hooks';
import { PageHeader, Section, ComingSoon } from '~/components';
import { text } from '~/theme/tokens';
import { useStatements, useBalance, useProfile, usePayments, useEnsureRegistered } from '~/billing/useBilling';
import { paymentsToCsv } from '~/billing/model';
import { money, usdBalance, brandName, runway } from '~/billing/format';
import { normalizeAccount, newIdempotencyKey, toCents } from '~/billing/api';
import { cardReturnStatus, readCardBefore, readCheckoutAmount } from '~/billing/checkout';
import { isBillingConfigured } from '~/billing/billingConfig';
import { ComputeProvider } from '~/compute/ComputeProvider';
import { BillingPayments } from './BillingPayments';
import { BillingHistory } from './BillingHistory';
import { BillingMonths } from './BillingMonths';
import { ReplaceCardDialog } from './ReplaceCardDialog';

/**
 * Billing — one page (mockup board dv_13_bill): balance, plan and payment method
 * on top (the balance once, never per month), then the months, the open one
 * expanded with Used, Charged and Top-ups and what was used, then Payments.
 * Data: payment-service (account, balance, statements, payments) and, for the
 * live "Used", the inference and compute gateways' meters (BillingMonths).
 */
const Billing = () => {
  const account = useAccount();
  const statements = useStatements();
  const balance = useBalance();
  const profile = useProfile();
  const payments = usePayments();
  // Register the account on first visit so a top-up doesn't fail with
  // not_registered (#190 follow-up); the balance reads once it is registered.
  useEnsureRegistered(profile, balance.reload);
  const [addOpen, setAddOpen] = useState(false);

  // The account menu and the low-balance alert deep-link to `/billing?add=1` to
  // open the Add funds dialog directly (#190 review: one dialog, opened from
  // Billing, the account menu and the low-balance warning).
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('add') === '1') setAddOpen(true);
  }, [searchParams]);
  const closeAdd = () => {
    setAddOpen(false);
    if (searchParams.has('add')) {
      searchParams.delete('add');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const reloadPayments = () => {
    balance.reload();
    profile.reload();
    payments.reload();
  };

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
  const [checkoutOk, setCheckoutOk] = useState<number | null>(null);
  // Back from Replace card: the card on file before Stripe (see checkout.ts), until dismissed.
  const [cardReturn, setCardReturn] = useState<{ before: string | null } | null>(null);
  const [pollDone, setPollDone] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const result = q.get('checkout');
    if (!result) return;
    if (result === 'card') setCardReturn({ before: readCardBefore() });
    const paid = result === 'card' ? null : readCheckoutAmount();
    if (result === 'success') setCheckoutOk(paid ?? 0);
    q.delete('checkout');
    const rest = q.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    reloadPayments();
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
  const bal = balance.data;
  // How long the balance lasts at this month's use, as the open month's statement estimates it.
  const runwayDays = statements.data?.find((s) => s.status === 'open')?.estimate?.runway_days;
  const runwayText =
    bal != null && bal > 0 && runwayDays != null && runwayDays >= 0
      ? `${runway(runwayDays, 1).text} at this month’s use`
      : null;

  const downloadCsv = () => {
    const blob = new Blob([paymentsToCsv(payments.data)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'payments.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  };

  const card = profile.data?.card ?? null;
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

      {(balance.error || profile.error) && (
        <Typography color="error" variant="body2">
          {balance.error ?? profile.error}
        </Typography>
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

      {checkoutOk != null && (
        <Alert severity="success" onClose={() => setCheckoutOk(null)}>
          {checkoutOk > 0 ? `${money(checkoutOk)} paid.` : 'Payment received.'} Your balance updates in a minute or two.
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
          <Typography sx={{ ...text.amount, fontVariantNumeric: 'tabular-nums' }}>
            {balance.loading && bal == null ? '…' : usdBalance(bal)}
          </Typography>
          <Typography sx={{ ...text.secondary, marginTop: '4px' }}>{runwayText ?? autoStatus}</Typography>
          <Stack direction="row" alignItems="center" spacing={1.5} sx={{ marginTop: 'auto', paddingTop: '16px' }}>
            <Button variant="outlined" color="secondary" size="small" onClick={() => setAddOpen(true)}>
              Add funds
            </Button>
            {runwayText && <Typography sx={text.secondary}>{autoStatus}</Typography>}
          </Stack>
        </Section>
        <Section title="Plan" actions={<ComingSoon />} fill>
          <Typography sx={text.value}>Pay as you go</Typography>
          <Box sx={{ marginTop: 'auto', paddingTop: '16px' }}>
            <Button variant="outlined" color="secondary" size="small" disabled>
              Change plan
            </Button>
          </Box>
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
              onPaid={reloadPayments}
              onCancel={closeAdd}
              idemKeyFor={idemKeyFor}
              clearIdem={clearIdem}
            />
          )}
        </DialogContent>
      </Dialog>

      {pubkey && <ReplaceCardDialog open={cardOpen} account={pubkey} card={card} onClose={() => setCardOpen(false)} />}

      {/* The months: Used (live, from the gateways), Charged and Top-ups (statements). */}
      <ComputeProvider>
        <BillingMonths statements={statements} payments={payments.data} />
      </ComputeProvider>

      {/* Payments — every payment, with a CSV export. Becomes Transactions
          (top-ups and charges, from payment-service) once that route ships. */}
      <Section
        title="Payments"
        actions={
          <>
            <Button
              variant="outlined"
              color="secondary"
              size="small"
              onClick={downloadCsv}
              disabled={!payments.data?.length}
            >
              Download CSV
            </Button>
            <Button variant="outlined" color="secondary" size="small" disabled>
              PDF
            </Button>
            <ComingSoon />
          </>
        }
      >
        <BillingHistory payments={payments.data} loading={payments.loading} />
      </Section>
    </Stack>
  );
};

export default observer(Billing);
