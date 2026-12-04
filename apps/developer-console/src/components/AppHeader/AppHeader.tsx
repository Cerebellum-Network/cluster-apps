import { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Box, Stack, Typography, Logo } from '@cluster-apps/ui';

import { DDC_CLUSTER_NAME } from '~/constants';
import { color } from '~/theme/tokens';
import { AccountDropdown } from '../AccountDropdown';
import { Pill } from '../Pill';
import { usePlans, useProfile } from '~/billing/useBilling';
import { accountPlan } from '~/billing/plans';

/** The account's plan as a badge (mockup: next to the account); it opens Change plan. */
const PlanBadge = () => {
  const profile = useProfile();
  const plans = usePlans();
  const id = profile.data?.plan;
  if (!id) return null;
  const name = accountPlan(profile.data, plans.data)?.name ?? id;
  return (
    <Box
      component={NavLink}
      to="/billing?plan=1"
      aria-label={`Plan: ${name}. Change plan`}
      sx={{ textDecoration: 'none' }}
    >
      <Pill tone="primary">{name}</Pill>
    </Box>
  );
};

export type AppHeaderProps = {
  /** Controls left of the account menu (Docs / Discord). */
  right?: ReactNode;
};

/**
 * The app's top bar (#192 review): 56px, white with a bottom border, the logo and
 * product name on the left, Docs/Discord + the account menu on the right. Supplied
 * as the shared Layout's `header` override so the shared package is untouched.
 */
const AppHeader = ({ right }: AppHeaderProps) => (
  <Box
    component="header"
    sx={{
      height: 56,
      flexShrink: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0 24px',
      backgroundColor: color.surface,
      borderBottom: `1px solid ${color.border}`,
    }}
  >
    <Logo>
      <Typography sx={{ fontSize: 15, fontWeight: 700, lineHeight: 1.15, color: 'text.primary' }}>
        {DDC_CLUSTER_NAME} Developer Console
      </Typography>
      <Typography sx={{ fontSize: 12, color: color.textTertiary, lineHeight: 1.2 }}>Powered by Cere Network</Typography>
    </Logo>
    <Stack direction="row" spacing={1.5} alignItems="center">
      {right}
      <PlanBadge />
      <AccountDropdown />
    </Stack>
  </Box>
);

export default AppHeader;
