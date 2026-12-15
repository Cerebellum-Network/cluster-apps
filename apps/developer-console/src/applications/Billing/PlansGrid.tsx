import { Alert, Box, Button, Stack, Typography } from '@cluster-apps/ui';
import type { ReactNode } from 'react';

import { PlanCard } from '~/components/PlanCard';
import { TalkToUsButton } from '~/components/TalkToUsButton';
import { DDC_CLUSTER_NAME } from '~/constants';
import { byFee, customBlurb, customOffers, type CustomPlan, type Plan, type Trials } from '~/billing/plans';
import { planRows } from '~/billing/welcome';
import { color, text } from '~/theme/tokens';

/**
 * The plan cards side by side (mockup board 12): the catalogue by fee, then a
 * plan agreed one to one (Custom, "Talk to us" to the address the cluster sets
 * on its Plans page; with none set, it isn't shown). The account's plan is
 * marked; an account on a plan off the catalogue (retired, or set for it) sees
 * it by its name. What each card's button does is the caller's (`action`).
 */
export function PlansGrid({
  plans,
  plansError,
  onRetryPlans,
  custom,
  trials,
  current,
  currentPlan,
  hasCard,
  action,
}: {
  /** The public plans; null while loading or after a failed load. */
  plans: Plan[] | null;
  plansError: string | null;
  onRetryPlans: () => void;
  custom: CustomPlan[] | null;
  /** The credits to try the cluster gives, for the free plan's card. */
  trials: Trials | null;
  /** The account's plan id. */
  current: string | null;
  /** The terms the account is on (termsInForce). */
  currentPlan: Plan | null;
  hasCard: boolean;
  action: (p: Plan) => ReactNode;
}) {
  const sorted = plans ? byFee(plans) : [];
  const listed = sorted.some((p) => p.id === current);
  const agreed = customOffers(custom);

  const customCard = (c: CustomPlan) => (
    <Stack
      key={c.id}
      gap="8px"
      sx={{
        flex: 0.8,
        minWidth: 0,
        padding: '20px 24px',
        borderRadius: '16px',
        backgroundColor: color.primaryTint,
        ...(c.id === current && { border: `2px solid ${color.primary}`, padding: '18px 22px' }),
      }}
    >
      <Stack direction="row" flexWrap="wrap" alignItems="baseline" justifyContent="space-between" columnGap="12px">
        <Typography sx={{ fontSize: 20, fontWeight: 700 }}>{c.name}</Typography>
        <Typography sx={{ fontSize: 15, fontWeight: 500, color: color.textSecondary }}>
          price agreed with you
        </Typography>
      </Stack>
      <Typography sx={{ ...text.secondary, fontSize: 14, margin: '-4px 0 4px' }}>
        More than Pro, with limits set for you.
      </Typography>
      <Typography sx={{ fontSize: 15, lineHeight: '22px', color: color.textSecondary, flex: 1 }}>
        {customBlurb(DDC_CLUSTER_NAME)}
      </Typography>
      <Box sx={{ paddingTop: '8px' }}>
        {c.id === current ? (
          <Button variant="outlined" color="secondary" fullWidth disabled>
            Current plan
          </Button>
        ) : (
          <TalkToUsButton />
        )}
      </Box>
    </Stack>
  );
  // A plan off the catalogue and not offered as Custom (retired, or set for
  // this account): marked as theirs, by its name and what it gives, with no
  // price claim (a fee agreed one to one is not the console's to state).
  const ownCard =
    current != null && !listed && !agreed.some((c) => c.id === current) ? (
      <Stack
        key="own"
        gap="8px"
        sx={{ flex: 1, minWidth: 0, padding: '19px 23px', borderRadius: '16px', border: `2px solid ${color.primary}` }}
      >
        <Typography sx={{ fontSize: 20, fontWeight: 700 }}>Current plan</Typography>
        <Typography sx={{ ...text.secondary, fontSize: 14 }}>{currentPlan?.name ?? current}</Typography>
        <Stack>
          {(currentPlan ? planRows(currentPlan, null) : []).map((r) => (
            <Stack
              key={r.label}
              direction="row"
              justifyContent="space-between"
              gap="12px"
              sx={{ padding: '7px 0', borderTop: `1px solid ${color.border}`, fontSize: 15 }}
            >
              <Box sx={{ color: color.textSecondary }}>{r.label}</Box>
              <Box sx={{ fontWeight: 500 }}>{r.value}</Box>
            </Stack>
          ))}
        </Stack>
      </Stack>
    ) : null;
  const customCards = [...(ownCard ? [ownCard] : []), ...agreed.map(customCard)];

  // A failed load, or a catalogue with nothing in it: never an endless
  // "Loading plans…" or an empty grid.
  if ((!plans && plansError) || (plans && sorted.length + customCards.length === 0))
    return (
      <Alert
        severity="warning"
        action={
          <Button color="inherit" size="small" onClick={onRetryPlans}>
            Retry
          </Button>
        }
      >
        Plans aren’t available right now.
      </Alert>
    );
  if (!plans) return <Typography sx={text.secondary}>Loading plans…</Typography>;
  return (
    <Stack direction={{ xs: 'column', md: 'row' }} gap="20px" alignItems="stretch">
      {sorted.map((p) => (
        <PlanCard key={p.id} plan={p} mine={p.id === current} rows={planRows(p, trials, hasCard)} action={action(p)} />
      ))}
      {customCards}
    </Stack>
  );
}
