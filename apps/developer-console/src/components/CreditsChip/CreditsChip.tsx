import { useMemo, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Box, Button, LoadingButton, Stack, Typography } from '@cluster-apps/ui';
import { Popover } from '@mui/material';

import { onItsWay, pendingCents } from '~/billing/accountBar';
import { monthLabel, usd, usdExact } from '~/billing/format';
import { creditsSummary, trialCreditsReceived } from '~/billing/plans';
import { useAddCard } from '~/billing/useAddCard';
import { useBalance, usePayments, usePlans, usePrices, useProfile } from '~/billing/useBilling';
import { monthOf } from '~/billing/usage';
import { pricesPart, useMeterKey, useMonthInference, useMonthSandboxes } from '~/billing/useMonthUsage';
import { usedOf } from '~/billing/usedOf';
import { ComputeProvider } from '~/compute/ComputeProvider';
import type { ModelManifest } from '~/inference/gateway';
import { color, text } from '~/theme/tokens';

const Row = ({ label, value }: { label: string; value: string }) => (
  <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={2}>
    <Typography sx={text.secondary}>{label}</Typography>
    <Typography sx={{ ...text.body, fontWeight: 600 }}>{value}</Typography>
  </Stack>
);

/** Manifests only name a model's unit, which this figure doesn't show. */
const NO_MANIFESTS = new Map<string, ModelManifest['pricing']>();

/**
 * The month's use so far: Billing's "Used this month", from the same reads.
 * Mounted while the popover is open, so the header reads nothing until then.
 */
const CurrentSpend = ({ month }: { month: string }) => {
  const prices = usePrices();
  const unit = useMemo(() => pricesPart(prices), [prices]);
  const meter = useMeterKey();
  const inference = useMonthInference(month, true, meter, NO_MANIFESTS, unit);
  const sandboxes = useMonthSandboxes(month, true, unit);
  const used = usedOf(inference, sandboxes);
  const note = meter.signIn
    ? 'Open Usage and billing to read it.'
    : used.kind === 'ready' && sandboxes.kind === 'error'
      ? sandboxes.message
      : null;
  return (
    <>
      <Row
        label="Current spend"
        value={used.kind === 'ready' ? usdExact(used.data.usd) : used.kind === 'loading' && !note ? '…' : '—'}
      />
      {note && <Typography sx={text.secondary}>{note}</Typography>}
    </>
  );
};

/**
 * The header's balance chip: the balance at a glance and, on click, the
 * month's spend, the trial credits received and what a card still unlocks
 * (Modal's credits popover). Billing has the detail.
 */
const CreditsChip = () => {
  const balance = useBalance();
  const profile = useProfile();
  const plans = usePlans();
  const payments = usePayments();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const addCard = useAddCard();

  const month = monthOf(Date.now());
  const hasCard = !!profile.data?.card;
  const summary = creditsSummary(plans.trials, hasCard, trialCreditsReceived(payments.data));
  const landing = pendingCents(payments.data);

  if (!profile.data) return null;
  const close = () => setOpen(false);

  return (
    <>
      <Button
        ref={anchor}
        size="small"
        variant="outlined"
        color="secondary"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        sx={{ borderRadius: '16px', paddingX: '12px', fontWeight: 600 }}
      >
        {balance.data == null ? 'Balance' : usd(balance.data)}
        {summary.unlock != null && (
          <Box component="span" sx={{ marginLeft: '8px', color: color.primary, fontWeight: 600 }}>
            {`+${usd(summary.unlock)}`}
          </Box>
        )}
      </Button>
      <Popover
        open={open}
        anchorEl={anchor.current}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 320, padding: '16px', marginTop: '6px', borderRadius: '12px' } } }}
      >
        <Stack spacing={1.25}>
          <Typography sx={text.label}>{`${monthLabel(month)} so far`}</Typography>
          <ComputeProvider>
            <CurrentSpend month={month} />
          </ComputeProvider>
          <Row label="Balance" value={balance.data == null ? '…' : usd(balance.data)} />
          {landing > 0 && <Typography sx={text.secondary}>{onItsWay(landing)}</Typography>}
          {summary.full != null && (
            <Row label="Trial credits received" value={`${usd(summary.received)} of ${usd(summary.full)}`} />
          )}
          {summary.full != null && (
            <Box sx={{ height: 6, borderRadius: 3, backgroundColor: color.grid, overflow: 'hidden' }}>
              <Box
                sx={{
                  height: '100%',
                  width: `${Math.min(100, (summary.received / summary.full) * 100)}%`,
                  backgroundColor: color.primary,
                }}
              />
            </Box>
          )}
          {summary.unlock != null && (
            <Box sx={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: color.primaryTint }}>
              <Typography sx={text.body}>
                {`Add a card to unlock ${usd(summary.unlock)} more in credits. Nothing is charged until they are used.`}
              </Typography>
              {/* Straight to Stripe's card page (setup mode), no dialog first. */}
              <LoadingButton
                onClick={() => void addCard.start(profile.data?.card ?? null, { noticeShown: true })}
                loading={addCard.starting}
                disabled={!!addCard.blocked}
                size="small"
                variant="contained"
                sx={{ marginTop: '8px' }}
              >
                Add a card
              </LoadingButton>
              {(addCard.blocked ?? addCard.notice) && (
                <Typography sx={{ ...text.secondary, marginTop: '6px' }}>
                  {addCard.blocked ?? addCard.notice}
                </Typography>
              )}
              {addCard.error && addCard.error !== addCard.blocked && (
                <Typography role="alert" sx={{ ...text.secondary, color: color.danger, marginTop: '6px' }}>
                  {addCard.error}
                </Typography>
              )}
            </Box>
          )}
          <Button component={NavLink} to="/billing" onClick={close} size="small" variant="text" color="secondary">
            Usage and billing
          </Button>
        </Stack>
      </Popover>
    </>
  );
};

export default CreditsChip;
