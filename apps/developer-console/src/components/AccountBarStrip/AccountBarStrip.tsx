import { Box } from '@cluster-apps/ui';
import { CircularProgress, Link } from '@mui/material';
import { NavLink } from 'react-router-dom';

import { accountBar, ADD_CARD_TO, type BarTone } from '~/billing/accountBar';
import { cardCreditStrip, trialCreditsReceived } from '~/billing/plans';
import { useAddCard } from '~/billing/useAddCard';
import { monthOf } from '~/billing/usage';
import { useBalance, useLateDeposits, usePayments, usePlans, useProfile, useStatements } from '~/billing/useBilling';

import { color } from '~/theme/tokens';

const TONES: Record<BarTone, { bg: string; fg: string }> = {
  green: { bg: color.successTint, fg: '#124a26' },
  amber: { bg: color.warningTint, fg: '#7a2e08' },
  red: { bg: '#FDECEC', fg: '#8e1c1c' },
};

/**
 * The bar across the top of every page (the mockup's green bar): the most
 * urgent thing about the account's money, from `accountBar` — $0 (red), money
 * that hasn't landed or a balance about to run out (amber), the card trial
 * (green) — or nothing. Red waits until plans, payments and balance have all
 * been read: a card offer or a credit on its way is then no longer unknown.
 */
export const AccountBarStrip = () => {
  const profile = useProfile();
  const plans = usePlans();
  const balance = useBalance();
  const payments = usePayments();
  const statements = useStatements();
  const late = useLateDeposits();
  const addCard = useAddCard();
  const month = monthOf(Date.now());
  const statement = (statements.data ?? []).find((s) => s.month === month) ?? null;
  if (!profile.settled || profile.error || !profile.data) return null;
  const bar = accountBar({
    balance: balance.data ?? null,
    runwayDays: statement?.estimate?.runway_days ?? null,
    cardStrip: cardCreditStrip(plans.trials, !!profile.data.card, trialCreditsReceived(payments.data)),
    payments: payments.data ?? null,
    late,
  });
  const settled = plans.settled && payments.settled && balance.settled;
  if (!bar || (bar.tone === 'red' && !settled)) return null;
  const tone = TONES[bar.tone];
  const linkSx = { color: 'inherit', fontWeight: 600, marginLeft: '6px', textDecorationColor: 'inherit' };
  // Add a card goes straight to Stripe's card page (no dialog first).
  const isCard = bar.action.to === ADD_CARD_TO;
  return (
    <Box
      role="status"
      sx={{
        backgroundColor: tone.bg,
        color: tone.fg,
        textAlign: 'center',
        fontSize: 13,
        lineHeight: '18px',
        padding: '8px 16px',
      }}
    >
      {bar.message}{' '}
      {isCard ? (
        <Link
          component="button"
          type="button"
          disabled={addCard.starting || !!addCard.blocked}
          aria-busy={addCard.starting}
          onClick={() => void addCard.start(profile.data?.card ?? null, { noticeShown: true })}
          sx={{ ...linkSx, font: 'inherit', fontWeight: 600, verticalAlign: 'baseline' }}
        >
          {bar.action.label}
          {addCard.starting && (
            <CircularProgress size={12} color="inherit" sx={{ marginLeft: '6px', verticalAlign: 'middle' }} />
          )}
        </Link>
      ) : (
        <Link component={NavLink} to={bar.action.to} sx={linkSx}>
          {bar.action.label}
        </Link>
      )}
      {isCard && (addCard.blocked ?? addCard.notice) && (
        <Box component="span" sx={{ display: 'block', marginTop: '4px' }}>
          {addCard.blocked ?? addCard.notice}
        </Box>
      )}
      {isCard && addCard.error && addCard.error !== addCard.blocked && (
        <Box component="span" role="alert" sx={{ display: 'block', marginTop: '4px', color: '#8e1c1c' }}>
          {addCard.error}
        </Box>
      )}
    </Box>
  );
};
