import { Box, Stack, Typography } from '@cluster-apps/ui';
import type { ReactNode } from 'react';

import { feeAmount, planTagline, type PlanRow } from '~/billing/welcome';
import { isPaid, type Plan } from '~/billing/plans';
import { color, text } from '~/theme/tokens';

import { Pill } from '../Pill';

/**
 * One plan as the mockup boards draw it (dv_01 and dv_12): name and fee, a
 * one-line pitch, labelled rows, and the action. The same card on the public
 * page and on Billing’s Plans tab; `mine` marks the account's plan.
 */
export const PlanCard = ({
  plan,
  rows,
  action,
  mine,
}: {
  plan: Pick<Plan, 'name' | 'fee_cents'>;
  rows: PlanRow[];
  action: ReactNode;
  mine?: boolean;
}) => (
  <Stack
    component="section"
    gap="8px"
    sx={{
      flex: 1,
      minWidth: 0,
      padding: '20px 24px',
      borderRadius: '16px',
      backgroundColor: color.surface,
      border: `1px solid ${color.border}`,
      ...((mine || isPaid(plan)) && {
        border: `2px solid ${color.primary}`,
        padding: '19px 23px',
        boxShadow: '0 14px 32px rgba(88,101,242,0.12)',
      }),
    }}
  >
    <Stack direction="row" alignItems="baseline" justifyContent="space-between" gap="12px">
      <Stack direction="row" alignItems="center" gap="10px" sx={{ fontSize: 20, fontWeight: 700 }}>
        {plan.name}
        {mine && <Pill tone="primary">Current plan</Pill>}
      </Stack>
      <Box>
        <Box component="span" sx={text.amount}>
          {feeAmount(plan.fee_cents)}
        </Box>
        <Box component="span" sx={{ ...text.body, fontWeight: 500, color: color.textSecondary }}>
          {' '}
          a month
        </Box>
      </Box>
    </Stack>
    <Typography sx={{ ...text.secondary, fontSize: 14, margin: '-4px 0 4px' }}>{planTagline(plan)}</Typography>
    <Stack>
      {rows.map((r) => (
        <Stack
          key={r.label}
          direction="row"
          justifyContent="space-between"
          gap="12px"
          sx={{ padding: '7px 0', borderTop: `1px solid ${color.border}`, fontSize: 15 }}
        >
          <Box sx={{ color: color.textSecondary }}>{r.label}</Box>
          <Box sx={{ fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.value}</Box>
        </Stack>
      ))}
    </Stack>
    <Box sx={{ marginTop: 'auto', paddingTop: '8px' }}>{action}</Box>
  </Stack>
);
