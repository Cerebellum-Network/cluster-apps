import { useCallback, useRef, useState } from 'react';
import { useWalletConnect, type ConnectedWallet } from '@cef-ai/wallet-react';

import { failureOf, needsClick, normalizeKey as normalize, signIn } from '~/api/signIn';
import { config } from '~/config';

import { describeError, useSession } from './SessionProvider';

/**
 * Where a one-click sign-in is:
 *  - `wallet`: the wallet is connecting (passkey at the wallet);
 *  - `signing`: the wallet signs the console backend's challenge;
 *  - `checking`: the backend checks the signature and reads the role from the blockchain;
 *  - `needs-click`: the wallet asked for one more click from the page before it signs.
 */
export type SignInPhase = 'idle' | 'wallet' | 'signing' | 'checking' | 'needs-click';

/**
 * Sign-in in one step. One click connects the SSCP wallet and, as soon as it
 * is connected, asks it to sign the backend's challenge: the signature proves
 * the person holds the wallet's key, and the backend reads that key's role
 * from the blockchain. A wallet resumed from an earlier visit is offered as
 * "Continue as …": the same click signs (the wallet may ask for the passkey).
 * Mounted on the sign-in page only, so no other page loads the wallet.
 */
export function useWalletSignIn() {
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
  const resumed = w.wallet ? normalize(w.wallet.publicKeyHex) : null;

  const sign = useCallback(
    async (cw: ConnectedWallet) => {
      pending.current = cw;
      setPhase('signing');
      try {
        const s = await signIn(session.api, normalize(cw.publicKeyHex), cw.signer, () => setPhase('checking'));
        pending.current = null;
        session.adopt(s);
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
      }
    },
    [session],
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
        });
    },
    [sign],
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
    if (pending.current) void sign(pending.current);
  }, [sign]);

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
