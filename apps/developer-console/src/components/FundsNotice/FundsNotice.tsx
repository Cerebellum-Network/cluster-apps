import { Box } from '@cluster-apps/ui';
import { Link } from '@mui/material';
import { NavLink } from 'react-router-dom';

import { accountBar, type BarTone } from '~/billing/accountBar';
import { cardCreditStrip, trialCreditsReceived } from '~/billing/plans';
import { monthOf } from '~/billing/usage';
import { useBalance, usePayments, usePlans, useProfile, useStatements } from '~/billing/useBilling';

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
 * (green) — or nothing.
 */
export const AccountBarStrip = () => {
  const profile = useProfile();
  const plans = usePlans();
  const balance = useBalance();
  const payments = usePayments();
  const statements = useStatements();
  const month = monthOf(Date.now());
  const statement = (statements.data ?? []).find((s) => s.month === month) ?? null;
  if (!profile.settled || profile.error || !profile.data) return null;
  const bar = accountBar({
    balance: balance.data ?? null,
    runwayDays: statement?.estimate?.runway_days ?? null,
    cardStrip: cardCreditStrip(plans.trials, !!profile.data.card, trialCreditsReceived(payments.data)),
    payments: payments.data ?? null,
  });
  if (!bar) return null;
  const tone = TONES[bar.tone];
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
      <Link
        component={NavLink}
        to={bar.action.to}
        sx={{ color: 'inherit', fontWeight: 600, marginLeft: '6px', textDecorationColor: 'inherit' }}
      >
        {bar.action.label}
      </Link>
    </Box>
  );
};
