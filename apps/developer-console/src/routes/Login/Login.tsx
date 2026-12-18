import { Box, LoadingButton, Logo, Stack, Typography } from '@cluster-apps/ui';
import { observer } from 'mobx-react-lite';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { isPaid } from '~/billing/plans';
import { usePlans } from '~/billing/useBilling';
import { ClusterChip } from '~/components/ClusterChip';
import { PRIVACY_POLICY, TERMS_AND_CONDITIONS_LINK } from '~/constants';
import { docsConfig } from '~/docs/docsConfig';
import { color, text } from '~/theme/tokens';
import { useSession } from '~/wallet/session';
import { returnPath } from '../authGate';
import { forgetPlan, forgetTry, recalledPlan, recalledTry, rememberPlan, rememberTry } from './chosenPlan';

/** Where a model picked on the website opens once signed in. */
const INFERENCE_PATH = '/inference';

/** "$50", "$9.50": whole dollars when they are. */
const dollars = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`);

const link = { color: color.primary, fontWeight: 600, textDecoration: 'none' } as const;
/** Fine-print links: in the text's own colour, so they don't compete with the buttons. */
const muted = { color: 'inherit', textDecoration: 'underline' } as const;

/**
 * What the website's link asked for: `?plan=<id>` (Choose Pro) and
 * `?model=<id>` (Try it on a model). Ids are only matched against the plan
 * catalogue and put in the console's own paths, encoded.
 */
export function linkChoice(search: string): { plan: string | null; model: string | null } {
  const q = new URLSearchParams(search);
  const clean = (v: string | null) => (v && /^[\w.:/-]{1,128}$/.test(v) ? v : null);
  return { plan: clean(q.get('plan')), model: clean(q.get('model')) };
}

/**
 * A sign-in error in plain words. The wallet derives its keys from the
 * passkey (WebAuthn PRF); a browser or passkey manager without it fails with
 * `prf-unsupported` / `registration-unsupported`, which says nothing to a
 * developer. Other errors pass through as the wallet wrote them.
 */
export function signInError(error: string | null): string | null {
  if (!error) return null;
  if (/prf|registration-unsupported|not ?supported/i.test(error))
    return 'This browser or passkey manager can’t hold a passkey for this console. Try the latest Chrome, or another passkey manager, and sign in again.';
  return error;
}

/**
 * /login: one sign-in screen. The website (plans, models, prices) sends
 * people here from Get started (`/login`), Choose Pro (`/login?plan=pro`) or
 * a model (`/login?model=<id>`). Sign in uses a passkey the person already
 * has (the wallet's login never creates one); Create an account registers a
 * new passkey and wallet. Either way, once signed in, a paid plan opens its
 * step on Billing (add a card, confirm), a model opens the Inference guide
 * for it, and anything else lands on Home.
 */
const Login = observer(function Login() {
  const session = useSession();
  const location = useLocation();
  const plans = usePlans();
  const fromLink = linkChoice(location.search);
  // The link's choice, else one kept across a sign-in that reloaded the page.
  const [chosenId, setChosenId] = useState<string | null>(() => fromLink.plan ?? recalledPlan());
  const [tryTarget, setTryTarget] = useState<string | null>(() => fromLink.model ?? recalledTry());
  const chosen = plans.data?.find((p) => p.id === chosenId) ?? null;
  // Sign in is the wallet's login (`connecting`), Create an account its
  // registration (`waiting`): each button shows its own run.
  const signingIn = session.state === 'connecting';
  const creating = session.state === 'waiting';
  const busy = signingIn || creating;

  // A sign-in that ends without a wallet (closed, failed) drops what it stored;
  // the link's own choice stays on screen for the next try.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) wasBusy.current = true;
    else if (wasBusy.current && session.state !== 'connected') {
      wasBusy.current = false;
      forgetPlan();
      forgetTry();
      setChosenId(fromLink.plan);
      setTryTarget(fromLink.model);
    }
  }, [busy, session.state, fromLink.plan, fromLink.model]);
  useEffect(() => {
    if (session.state === 'connected') {
      forgetPlan();
      forgetTry();
    }
  }, [session.state]);

  if (session.state === 'connected') {
    // A plan chosen before sign-in needs the catalogue to know if it is paid.
    if (chosenId && plans.loading && !plans.data) return null;
    // A deep link the console sent here (router state only) comes first.
    const back = returnPath(location.state);
    const to =
      back !== '/'
        ? back
        : chosen && isPaid(chosen)
          ? `/billing?plan=${encodeURIComponent(chosen.id)}`
          : tryTarget
            ? `${INFERENCE_PATH}?quickstart=1&model=${encodeURIComponent(tryTarget)}`
            : '/';
    return <Navigate to={to} replace />;
  }

  const start = (how: 'connect' | 'create') => {
    if (chosenId) rememberPlan(chosenId);
    else forgetPlan();
    if (tryTarget) rememberTry(tryTarget);
    else forgetTry();
    if (how === 'create') session.createWallet();
    else session.connect();
  };
  const paid = chosen && isPaid(chosen) ? chosen : null;
  const docs = docsConfig.url;

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '20px',
        padding: '24px 16px',
        backgroundColor: color.page,
      }}
    >
      {/* The brand centred over the card; the cluster chip, when there is one, on its own line below it. */}
      <Stack alignItems="center" spacing={1.5}>
        <Logo>
          <Typography sx={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2 }}>Developer Console</Typography>
        </Logo>
        <ClusterChip />
      </Stack>
      <Stack
        component="main"
        spacing={2}
        sx={{
          width: '100%',
          maxWidth: 420,
          padding: '28px',
          borderRadius: '16px',
          border: `1px solid ${color.border}`,
          backgroundColor: color.surface,
        }}
      >
        <Typography component="h1" sx={text.pageTitle}>
          Sign in or create an account
        </Typography>
        {paid && (
          <Box sx={{ padding: '12px 14px', borderRadius: '10px', backgroundColor: color.primaryTint }}>
            <Typography sx={{ ...text.body, fontWeight: 600 }}>{`You chose ${paid.name}`}</Typography>
            <Typography sx={text.secondary}>
              {`${dollars(paid.fee_cents)} a month${
                paid.included_cents ? `, with ${dollars(paid.included_cents)} of usage included` : ''
              }. You add a card right after signing in.`}
            </Typography>
          </Box>
        )}
        <LoadingButton
          variant="contained"
          size="large"
          fullWidth
          loading={signingIn}
          disabled={busy}
          onClick={() => start('connect')}
        >
          Sign in
        </LoadingButton>
        <LoadingButton
          variant="outlined"
          size="large"
          fullWidth
          loading={creating}
          disabled={busy}
          onClick={() => start('create')}
        >
          Create an account
        </LoadingButton>
        <Typography sx={{ ...text.body, color: color.textSecondary }}>
          {paid
            ? 'New here? Create an account: your device makes a new passkey. Already have one? Sign in.'
            : 'New here? Create an account on the Free plan: your device makes a new passkey. Already have one? Sign in.'}
        </Typography>
        {session.error && (
          <Typography color="error" variant="caption">
            {signInError(session.error)}
          </Typography>
        )}
        <Typography sx={text.caption}>
          Your browser asks for Face ID, Touch ID or your device PIN; there is no password.
        </Typography>
        <Typography sx={{ ...text.caption, color: color.textTertiary, fontSize: 11, pt: 1 }}>
          By continuing you accept the{' '}
          <Box component="a" href={TERMS_AND_CONDITIONS_LINK} target="_blank" rel="noopener noreferrer" sx={muted}>
            terms
          </Box>{' '}
          and{' '}
          <Box component="a" href={PRIVACY_POLICY} target="_blank" rel="noopener noreferrer" sx={muted}>
            privacy policy
          </Box>
          .
        </Typography>
      </Stack>
      {docs && (
        <Box
          component="a"
          href={docsConfig.page()}
          target="_blank"
          rel="noopener noreferrer"
          sx={{ ...link, fontSize: 13 }}
        >
          Read the docs
        </Box>
      )}
    </Box>
  );
});

export default Login;
