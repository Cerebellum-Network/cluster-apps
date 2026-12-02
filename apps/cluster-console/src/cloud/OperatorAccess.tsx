import { useCallback, useReducer, useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, CircularProgress } from '@mui/material';

import type { Operator } from '~/api/operators';
import { color, text } from '~/components/ui';
import { operatorSessions } from '~/session/operatorSessionsStore';
import { useOperatorSignIn } from '~/session/useOperatorSignIn';

/**
 * The wallet's access to the Inference Operators on a page: one wallet
 * connection for all of them, and a re-render when an operator is signed in
 * to or its session ends.
 */
export function useOperatorAccess() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const signIn = useOperatorSignIn(bump);
  const signOut = useCallback(
    (op: Operator) => {
      operatorSessions.drop(op.id);
      bump();
    },
    [bump],
  );
  return {
    ...signIn,
    /** Why the sign-in at login did not give a session at this operator, if it did not. */
    failure: (op: Operator): unknown => operatorSessions.failure(op.id),
    apiFor: (op: Operator) => operatorSessions.api(op),
    signedIn: (op: Operator) => operatorSessions.signedIn(op.id),
    signOut,
  };
}
export type OperatorAccess = ReturnType<typeof useOperatorAccess>;

/** The wallet's full key with Copy: what an operator's owner needs to add it as a member. */
export function CopyKey({ publicKey }: { publicKey: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard
      .writeText(publicKey)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };
  return (
    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
      <Typography component="code" sx={{ fontFamily: 'monospace', fontSize: 12.5, overflowWrap: 'anywhere' }}>
        {publicKey}
      </Typography>
      <Button variant="outlined" size="small" onClick={copy}>
        {copied ? 'Copied' : 'Copy key'}
      </Button>
    </Stack>
  );
}

/** "Sign in to Cere · Nebius": one compact button, or why the operator refused the wallet. */
export function OperatorSignIn({ op, access }: { op: Operator; access: OperatorAccess }) {
  const s = access.state(op.id);
  const failed = access.failure(op);
  if (s.notMemberKey) {
    return (
      <Stack spacing={1}>
        <Typography sx={{ fontSize: 13, color: color.warning }} role="status">
          This wallet may not act at {op.name}. Send this key to the provider team's owner to be added as a proxy.
        </Typography>
        <CopyKey publicKey={s.notMemberKey} />
      </Stack>
    );
  }
  return (
    <Box>
      <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
        {s.needsClick ? (
          <Button size="small" variant="contained" onClick={() => access.resume(op)}>
            Continue
          </Button>
        ) : (
          <Button
            size="small"
            variant="contained"
            disabled={s.busy}
            onClick={() => access.start(op)}
            startIcon={s.busy ? <CircularProgress size={14} color="inherit" /> : undefined}
          >
            {failed ? 'Sign in again' : `Sign in to ${op.name}`}
          </Button>
        )}
        <Typography sx={text.caption}>
          {s.needsClick
            ? 'The wallet needs one more click to sign you in.'
            : failed
              ? `${op.name} did not sign you in with the console: it may be down or refused this wallet.`
              : 'The operator holds its own session for this wallet.'}
        </Typography>
      </Stack>
      {s.error && (
        <Typography role="alert" sx={{ marginTop: 1, fontSize: 13, color: color.danger }}>
          {s.error}
        </Typography>
      )}
    </Box>
  );
}
