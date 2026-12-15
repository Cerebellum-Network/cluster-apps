import { Box, Button, Stack, Typography } from '@cluster-apps/ui';
import { Link } from '@mui/material';
import { NavLink } from 'react-router-dom';

import { cardCreditStrip } from '~/billing/plans';
import { usePlans, useProfile } from '~/billing/useBilling';

import { color } from '~/theme/tokens';

/** "Add funds" banner for an account with no balance yet (Home and Inference). */
export const FundsNotice = ({ message }: { message: string }) => (
  <Stack
    direction="row"
    alignItems="center"
    justifyContent="space-between"
    spacing={2}
    marginBottom="16px"
    padding="14px 20px"
    borderRadius="12px"
    sx={{ backgroundColor: color.primaryTint, border: `1px solid ${color.border}` }}
  >
    <Typography variant="body2">{message}</Typography>
    <Button component={NavLink} to="/billing?add=1" sx={{ flexShrink: 0 }}>
      Add funds
    </Button>
  </Stack>
);

/**
 * The card-trial strip (`cardCreditStrip`), across the top of every page while
 * the account has no card and the cluster gives a card trial (the mockup's
 * green bar). Add a card opens Billing's card form, which charges nothing.
 */
export const CreditBar = () => {
  const profile = useProfile();
  const plans = usePlans();
  const message =
    profile.settled && !profile.error && profile.data ? cardCreditStrip(plans.trials, !!profile.data.card) : null;
  if (!message) return null;
  return (
    <Box
      role="status"
      sx={{
        backgroundColor: color.successTint,
        color: '#124a26',
        textAlign: 'center',
        fontSize: 13,
        lineHeight: '18px',
        padding: '8px 16px',
      }}
    >
      {message}{' '}
      <Link
        component={NavLink}
        to="/billing?card=1"
        sx={{ color: 'inherit', fontWeight: 600, marginLeft: '6px', textDecorationColor: 'inherit' }}
      >
        Add a card
      </Link>
    </Box>
  );
};
