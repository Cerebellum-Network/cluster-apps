import { Box, Button, LoadingButton, Stack, Typography } from '@cluster-apps/ui';
import { observer } from 'mobx-react-lite';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { styled } from '@mui/material';

import { money } from '~/billing/format';
import { byFee, isPaid, planLines, trialLines, type Plan, type Trials } from '~/billing/plans';
import { usePlans } from '~/billing/useBilling';
import { color, text } from '~/theme/tokens';

import { Terms } from './Login.styled';
import { DDC_CLUSTER_NAME, PRIVACY_POLICY, TERMS_AND_CONDITIONS_LINK } from '~/constants';
import { useSession } from '~/wallet/session';
import { returnPath } from '../authGate';

const Screen = styled(Stack)(({ theme }) => ({
  minHeight: '100vh',
  justifyContent: 'center',
  alignItems: 'center',
  padding: theme.spacing(3),
}));

const Inner = styled(Stack)(({ theme }) => ({
  width: '100%',
  maxWidth: 900,
  alignItems: 'center',
  gap: theme.spacing(2),
}));

/**
 * Wallet sign-in. The old email-based Cere Wallet flow is replaced by the CEF
 * wallet (passkey) exposed through the React SessionProvider: `connect()` signs
 * in with an existing wallet, `createWallet()` registers a new one.
 */
/** One plan on the public page (mockup board 0): what it costs, what it gives, and Choose. */
function PlanCard({
  plan,
  trials,
  busy,
  onChoose,
}: {
  plan: Plan;
  trials: Trials | null;
  busy: boolean;
  onChoose: () => void;
}) {
  // A visitor has no card yet: the credits to try, as Change plan states them.
  const lines = [...trialLines(plan, trials, false), ...planLines(plan)];
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '18px',
        borderRadius: '12px',
        border: `1px solid ${color.border}`,
        backgroundColor: color.surface,
      }}
    >
      <Typography sx={text.title}>{plan.name}</Typography>
      <Typography sx={text.amount}>
        {money(plan.fee_cents / 100)}
        <Typography component="span" sx={{ ...text.secondary, marginLeft: '6px' }}>
          a month
        </Typography>
      </Typography>
      <Stack spacing="4px" sx={{ flex: 1 }}>
        {lines.map((l) => (
          <Typography key={l} sx={text.secondary}>
            {l}
          </Typography>
        ))}
      </Stack>
      <Button
        variant={isPaid(plan) ? 'contained' : 'outlined'}
        color={isPaid(plan) ? 'primary' : 'secondary'}
        disabled={busy || plan.sold_out}
        onClick={onChoose}
      >
        {plan.sold_out ? 'Sold out' : `Choose ${plan.name}`}
      </Button>
    </Box>
  );
}

const Login = observer(() => {
  const session = useSession();
  const location = useLocation();
  const plans = usePlans();
  // A plan chosen on this page: once signed in, a paid one opens its confirm
  // step on Billing (?plan=<id>), a free one lands on Inference.
  const [chosen, setChosen] = useState<Plan | null>(null);
  const busy = session.state === 'connecting' || session.state === 'waiting';
  // A sign-in that ends without a wallet (closed, failed) drops the choice, so
  // a later plain sign-in doesn't land on a plan picked before.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) wasBusy.current = true;
    else if (wasBusy.current && session.state !== 'connected') {
      wasBusy.current = false;
      setChosen(null);
    }
  }, [busy, session.state]);

  if (session.state === 'connected') {
    // Back to the page that sent the user here (router state only, never a URL
    // parameter), query and hash included: a deep link or a Stripe return
    // comes first; else the plan chosen here.
    const back = returnPath(location.state);
    const to =
      back !== '/' || !chosen ? back : isPaid(chosen) ? `/billing?plan=${encodeURIComponent(chosen.id)}` : '/inference';
    return <Navigate to={to} replace />;
  }

  return (
    <Screen>
      <Inner>
        <Typography variant="h1" textAlign="center">
          Welcome to {DDC_CLUSTER_NAME}
        </Typography>
        <Typography variant="h4" textAlign="center" sx={{ mt: 2, mb: 2 }}>
          Unlock the power of the first Web3 Data Cloud for real-world applications. Sign in with your Cere wallet to
          get started.
        </Typography>

        <LoadingButton fullWidth variant="contained" size="large" loading={busy} onClick={() => session.connect()}>
          Sign in with your wallet
        </LoadingButton>
        <Button fullWidth variant="outlined" size="large" disabled={busy} onClick={() => session.createWallet()}>
          Create a new wallet
        </Button>

        {session.error && (
          <Typography color="error" variant="caption" textAlign="center">
            {session.error}
          </Typography>
        )}

        {plans.data && plans.data.length > 0 && (
          <Stack spacing="12px" sx={{ width: '100%', marginTop: '24px' }}>
            <Typography variant="h4" textAlign="center">
              Plans
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: 'minmax(0, 1fr)',
                  sm: `repeat(${byFee(plans.data).length + (plans.custom?.length ?? 0)}, minmax(0, 1fr))`,
                },
                gap: '12px',
              }}
            >
              {byFee(plans.data).map((p) => (
                <PlanCard key={p.id} plan={p} trials={plans.trials} busy={busy} onChoose={() => setChosen(p)} />
              ))}
              {(plans.custom ?? []).map((c) => (
                <Box
                  key={c.id}
                  sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    padding: '18px',
                    borderRadius: '12px',
                    border: `1px dashed ${color.border}`,
                  }}
                >
                  <Typography sx={text.title}>{c.name}</Typography>
                  <Typography sx={text.secondary}>price agreed with you</Typography>
                  <Typography sx={{ ...text.secondary, flex: 1 }}>
                    More than any plan here, with limits set for you.
                  </Typography>
                  <Button variant="outlined" color="secondary" href={`mailto:${c.contact}`}>
                    Talk to us
                  </Button>
                </Box>
              ))}
            </Box>
            <Typography sx={{ ...text.secondary, textAlign: 'center' }}>
              On every plan you pay for what you use.
            </Typography>
            {/* Choose asks how to sign in: a first-time visitor has no wallet yet. */}
            {chosen && (
              <Stack
                spacing="10px"
                alignItems="center"
                sx={{ padding: '16px', borderRadius: '12px', border: `1px solid ${color.primary}` }}
              >
                <Typography sx={text.body} textAlign="center">
                  {`To ${isPaid(chosen) ? 'start' : 'use'} ${chosen.name}, sign in with your wallet, or create one if you are new.`}
                </Typography>
                <Stack direction="row" spacing={1.5}>
                  <LoadingButton variant="contained" loading={busy} onClick={() => session.connect()}>
                    Sign in with your wallet
                  </LoadingButton>
                  <Button variant="outlined" disabled={busy} onClick={() => session.createWallet()}>
                    Create a new wallet
                  </Button>
                  <Button variant="text" color="secondary" disabled={busy} onClick={() => setChosen(null)}>
                    Cancel
                  </Button>
                </Stack>
              </Stack>
            )}
          </Stack>
        )}

        <Terms textAlign="center" variant="caption" color="secondary">
          By using your Cere wallet you automatically agree to our
          <br />{' '}
          <a href={TERMS_AND_CONDITIONS_LINK} target="_blank" rel="noopener noreferrer">
            Terms &amp; Conditions
          </a>{' '}
          and{' '}
          <a href={PRIVACY_POLICY} target="_blank" rel="noopener noreferrer">
            Privacy Policy
          </a>
        </Terms>
      </Inner>
    </Screen>
  );
});

export default Login;
