import { useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, CircularProgress } from '@mui/material';

import { color, hairline, text } from '~/components/ui';
import { shortKey } from '~/format';

import type { SignInPhase, useWalletSignIn } from './useWalletSignIn';

const PHASE: Record<Exclude<SignInPhase, 'idle' | 'needs-click'>, string> = {
  wallet: 'Confirm with your passkey in the wallet…',
  signing: 'Signing you in…',
  checking: 'Checking with the console and your operators…',
  finishing: 'Confirm in the wallet that this machine is yours…',
};

/** The sign-in buttons, what the wallet is doing, and why it did not work: the sign-in page's and the connect page's. */
export function SignInActions({ s }: { s: ReturnType<typeof useWalletSignIn> }) {
  return (
    <>
      <Stack spacing={1.25}>
        {s.phase === 'needs-click' ? (
          <>
            <Button variant="contained" size="large" fullWidth onClick={s.resume}>
              Continue
            </Button>
            <Typography sx={{ ...text.caption, textAlign: 'center' }}>The wallet needs one more click.</Typography>
          </>
        ) : (
          <>
            <Button
              variant="contained"
              size="large"
              fullWidth
              onClick={s.start}
              disabled={s.busy || s.restoring}
              startIcon={s.busy ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              {s.resumed ? `Continue as ${shortKey(s.resumed)}` : 'Sign in with SSCP wallet'}
            </Button>
            {!s.resumed && (
              <Button variant="outlined" size="large" fullWidth onClick={s.create} disabled={s.busy || s.restoring}>
                Create a new wallet
              </Button>
            )}
            {s.resumed && !s.busy && (
              <Button variant="text" color="secondary" size="small" onClick={s.useAnother}>
                Use another wallet
              </Button>
            )}
          </>
        )}
        <Typography role="status" aria-live="polite" sx={{ ...text.secondary, minHeight: 18, textAlign: 'center' }}>
          {s.phase !== 'idle' && s.phase !== 'needs-click' ? PHASE[s.phase] : ''}
        </Typography>
      </Stack>

      {s.error && (
        <Typography role="alert" sx={{ marginTop: 1, fontSize: 13, color: color.danger }}>
          {s.error}
        </Typography>
      )}
      {s.deniedKey && <DeniedKey publicKey={s.deniedKey} />}
    </>
  );
}

/**
 * A refused wallet's full public key, so the person can send it to the cluster
 * manager and be granted access. Nowhere else in the console shows it before
 * sign-in succeeds.
 */
function DeniedKey({ publicKey }: { publicKey: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard
      .writeText(publicKey)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };
  return (
    <Box sx={{ marginTop: 2, padding: '12px 14px', border: hairline, borderRadius: '10px' }}>
      <Typography sx={{ ...text.secondary, fontSize: 13 }}>
        To get access, send this public key to the cluster manager.
      </Typography>
      <Typography
        component="code"
        sx={{ display: 'block', marginTop: 1, fontFamily: 'monospace', fontSize: 13, overflowWrap: 'anywhere' }}
      >
        {publicKey}
      </Typography>
      <Button variant="outlined" size="small" onClick={copy} sx={{ marginTop: 1.25 }}>
        {copied ? 'Copied' : 'Copy key'}
      </Button>
    </Box>
  );
}
