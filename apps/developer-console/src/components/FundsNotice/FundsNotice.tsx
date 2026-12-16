import { Button, Stack, Typography } from '@cluster-apps/ui';
import { NavLink } from 'react-router-dom';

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

/** The card-trial strip (`cardCreditStrip`): Add a card opens Billing's card form, which charges nothing. */
export const CreditNotice = ({ message }: { message: string }) => (
  <Stack
    direction="row"
    alignItems="center"
    justifyContent="space-between"
    spacing={2}
    marginBottom="16px"
    padding="14px 20px"
    borderRadius="12px"
    sx={{ backgroundColor: color.primaryTint, border: `1px solid ${color.primary}` }}
  >
    <Typography variant="body2">{message}</Typography>
    <Button component={NavLink} to="/billing?card=1" sx={{ flexShrink: 0 }}>
      Add a card
    </Button>
  </Stack>
);
