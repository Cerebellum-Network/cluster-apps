import { useCallback, useRef, useState } from 'react';
import { useWalletConnect, type ConnectedWallet } from '@cef-ai/wallet-react';

import { isNotMember, type Operator } from '~/api/operators';
import { needsClick, signOperator, walletMessage } from '~/api/signIn';
import { config } from '~/config';

import { describeError } from './SessionProvider';
import { operatorSessions } from './operatorSessionsStore';

const normalize = (pk: string) => pk.trim().toLowerCase().replace(/^0x/, '');

export interface OperatorSignInState {
  busy: boolean;
  /** The wallet asked for one more click from the page before it signs. */
  needsClick: boolean;
  error: string | null;
  /** The wallet's full key when this operator refused it as not a member. */
  notMemberKey: string | null;
}

/**
 * "Sign in again" on one Inference Operator: the sign-once flow for that
 * operator alone (one wallet signature over its challenge, plus the session
 * key's proof), answered with a token kept per operator. Mounted by
 * the Provider page only (one wallet connection for all its operators), so no
 * other page loads the wallet.
 */
export function useOperatorSignIn(onSignedIn: (op: Operator) => void) {
  const w = useWalletConnect({
    appId: config.appId,
    appName: config.appName,
    walletOrigin: config.walletOrigin,
    transport: config.walletTransport,
  });
  const [states, setStates] = useState<Record<string, OperatorSignInState>>({});
  const pending = useRef<Record<string, ConnectedWallet>>({});
  const set = (id: string, s: Partial<OperatorSignInState>) =>
    setStates((all) => ({
      ...all,
      [id]: { ...(all[id] ?? EMPTY), ...s },
    }));

  /** With the popup transport the wallet window stays open until the wallet session ends: see `useWalletSignIn`. */
  const closeWallet = useCallback(async () => {
    try {
      if (w.ceremonySurface() === 'popup') await w.logout();
    } catch {
      // Nothing to close.
    }
  }, [w]);

  const sign = useCallback(
    async (op: Operator, cw: ConnectedWallet) => {
      pending.current[op.id] = cw;
      set(op.id, { busy: true, needsClick: false, error: null, notMemberKey: null });
      try {
        const s = await signOperator(operatorSessions.api(op), normalize(cw.publicKeyHex), cw.signer);
        delete pending.current[op.id];
        operatorSessions.adopt(op.id, s);
        set(op.id, { busy: false });
        onSignedIn(op);
        await closeWallet();
      } catch (e) {
        if (needsClick(e)) {
          set(op.id, { busy: false, needsClick: true });
          return;
        }
        delete pending.current[op.id];
        await closeWallet();
        if (isNotMember(e)) {
          set(op.id, { busy: false, notMemberKey: normalize(cw.publicKeyHex) });
          return;
        }
        set(op.id, { busy: false, error: walletMessage(e) ?? describeError(e) });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onSignedIn, closeWallet],
  );

  /** The "Sign in" button: connect the wallet if needed, then sign this operator's challenge. */
  const start = useCallback(
    (op: Operator) => {
      set(op.id, { error: null, notMemberKey: null });
      if (w.wallet) {
        void sign(op, w.wallet);
        return;
      }
      set(op.id, { busy: true });
      w.connect()
        .then((cw) => sign(op, cw))
        .catch((e: unknown) => set(op.id, { busy: false, error: walletMessage(e) ?? describeError(e) }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w, sign],
  );

  const resume = useCallback(
    (op: Operator) => {
      const cw = pending.current[op.id];
      if (cw) void sign(op, cw);
    },
    [sign],
  );

  return { start, resume, state: (id: string): OperatorSignInState => states[id] ?? EMPTY };
}

const EMPTY: OperatorSignInState = { busy: false, needsClick: false, error: null, notMemberKey: null };
