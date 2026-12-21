import { useCallback, useRef, useState } from 'react';
import { useWalletConnect, type ConnectedWallet } from '@cef-ai/wallet-react';

import { failureOf, needsClick, normalizeKey as normalize, signOnce, type OperatorTarget } from '~/api/signIn';
import { config } from '~/config';

import { completeSignIn } from './completeSignIn';
import { clearDelegation, saveDelegation } from './delegation';
import { operatorSessions } from './operatorSessionsStore';
import { describeError, useSession } from './SessionProvider';

/**
 * Where a one-click sign-in is:
 *  - `wallet`: the wallet is connecting (passkey at the wallet);
 *  - `signing`: the wallet signs the delegation message (one signature for the console backend and every operator);
 *  - `checking`: the console backend and the operators check it, and the backend reads the roles;
 *  - `finishing`: signed in, and the page asks the same wallet for what it needs next (`then`);
 *  - `needs-click`: the wallet asked for one more click from the page before it signs.
 */
export type SignInPhase = 'idle' | 'wallet' | 'signing' | 'checking' | 'finishing' | 'needs-click';

/**
 * The delegation token Customers reads the accounts' emails with, from the
 * Payment Service. Asked for only after the backend accepted the wallet, and
 * never in the way of signing in: without it Customers names buckets by key.
 */
async function delegate(cw: ConnectedWallet, account: string) {
  clearDelegation();
  if (!config.paymentUrl) return;
  try {
    const d = await cw.requestDelegation({ capabilities: ['ddc-read'], appId: config.appId, ttl: DELEGATION_TTL });
    saveDelegation({ token: d.token, account, expiresAt: d.expiresAt });
  } catch {
    // No token: the console works; Customers shows keys and says "no token".
  }
}

/** As long as the backend session (its SESSION_TTL default): signed-in pages cannot re-mint it. */
const DELEGATION_TTL = '8h';

/**
 * Sign-in in one step. One click connects the SSCP wallet and, as soon as it
 * is connected, asks it to sign once (the delegation message for a browser-held
 * session key): the console backend and the operators the wallet acts at each
 * check that signature and the key's proof. Any wallet that proves its key gets
 * a session; the backend reads its roles from the blockchain. A wallet resumed from an earlier visit is offered as
 * "Continue as …": the same click signs (the wallet may ask for the passkey).
 * Mounted on the pages that sign in only, so no other page loads the wallet.
 *
 * `then` runs once the console session is in, while the wallet is still open
 * for this sign-in: what it asks the wallet to sign needs no second passkey.
 * Its failure does not undo the sign-in.
 */
export function useWalletSignIn(then?: (cw: ConnectedWallet, account: string) => Promise<void>) {
  const session = useSession();
  const w = useWalletConnect({
    appId: config.appId,
    appName: config.appName,
    walletOrigin: config.walletOrigin,
    transport: config.walletTransport,
  });
  const [phase, setPhase] = useState<SignInPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  /** The key of a wallet the backend refused for having no role, so the person can send it to the manager. */
  const [deniedKey, setDeniedKey] = useState<string | null>(null);
  const pending = useRef<ConnectedWallet | null>(null);
  /** The wallet signed in and asked for one more click before `then`. */
  const finishing = useRef<ConnectedWallet | null>(null);
  const resumed = w.wallet ? normalize(w.wallet.publicKeyHex) : null;

  /**
   * With the popup transport the wallet window stays open ("Waiting for host")
   * until the wallet session ends, and the SDK has no close-only call (only
   * `logout()`), so a finished or failed sign-in ends the wallet session. The
   * iframe transport has no window to close and keeps the session.
   */
  const closeWallet = useCallback(async () => {
    try {
      if (w.ceremonySurface() === 'popup') await w.logout();
    } catch {
      // Nothing to close.
    }
  }, [w]);

  const finish = useCallback(
    async (cw: ConnectedWallet) => {
      finishing.current = cw;
      setPhase('finishing');
      try {
        await then?.(cw, normalize(cw.publicKeyHex));
      } catch (e) {
        if (needsClick(e)) {
          setPhase('needs-click');
          return;
        }
        // Signed in all the same: the page asks again where it needs the signature.
      }
      finishing.current = null;
      setPhase('idle');
      await closeWallet();
    },
    [then, closeWallet],
  );

  const sign = useCallback(
    async (cw: ConnectedWallet) => {
      pending.current = cw;
      setPhase('signing');
      const account = normalize(cw.publicKeyHex);
      try {
        // The operators are public: a list that cannot be read only means no operator sessions now.
        const listed = await session.api.operators().catch(() => []);
        const targets: OperatorTarget[] = listed.map((op) => ({ op, api: operatorSessions.api(op) }));
        const done = await signOnce(session.api, normalize(cw.publicKeyHex), cw.signer, targets, () =>
          setPhase('checking'),
        );
        pending.current = null;
        completeSignIn(() => session.adopt(done.session), operatorSessions, done.operators);
        if (then) return void finish(cw);
        // In, first; the Payment Service token follows and never holds sign-in up (the wallet closes after it).
        void delegate(cw, account).finally(() => void closeWallet());
      } catch (e) {
        if (needsClick(e)) {
          setPhase('needs-click');
          return;
        }
        pending.current = null;
        setPhase('idle');
        const f = failureOf(e, cw.publicKeyHex, describeError);
        setDeniedKey(f.deniedKey);
        setError(f.error);
        await closeWallet();
      }
    },
    [session, closeWallet, then, finish],
  );

  /** Connect (or register) the wallet, then sign. Stays busy until the wallet popup settles. */
  const begin = useCallback(
    (open: () => Promise<ConnectedWallet>) => {
      setError(null);
      setDeniedKey(null);
      setPhase('wallet');
      open()
        .then((cw) => sign(cw))
        .catch((e: unknown) => {
          const f = failureOf(e, null, describeError);
          setPhase('idle');
          setError(f.error);
          void closeWallet();
        });
    },
    [sign, closeWallet],
  );

  /** The one button: connect if needed, then sign. */
  const start = useCallback(() => {
    if (w.wallet) {
      setError(null);
      setDeniedKey(null);
      void sign(w.wallet);
      return;
    }
    begin(() => w.connect());
  }, [w, sign, begin]);

  /**
   * "Create a new wallet": register an SSCP wallet (email code and passkey in
   * the popup, which can take minutes), then the same challenge sign-in.
   */
  const create = useCallback(() => begin(() => w.createWallet()), [w, begin]);

  /** The wallet asked for a click of its own: sign again from this one. */
  const resume = useCallback(() => {
    if (finishing.current) void finish(finishing.current);
    else if (pending.current) void sign(pending.current);
  }, [sign, finish]);

  const useAnother = useCallback(() => {
    setError(null);
    setDeniedKey(null);
    setPhase('idle');
    pending.current = null;
    void w.logout().catch(() => {});
  }, [w]);

  return {
    /** The account the wallet resumed from an earlier visit, if any. */
    resumed,
    restoring: w.status === 'resuming' && phase === 'idle',
    phase,
    busy: phase !== 'idle' && phase !== 'needs-click',
    error: error ?? session.error,
    deniedKey,
    start,
    create,
    resume,
    useAnother,
  };
}
