import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '~/api/client';
import type { IssuedCode, ProviderInvite } from '~/api/join';
import { ChainError } from '~/chain/extrinsic';

import { checksDue } from './connectModel';

/** How often the page reads the invite. */
export const READ_EVERY = 3000;
/** The backend checks a machine at most every 20 s; asked sooner, the page tries again after this. */
const TOO_SOON_MS = 5000;

export const message = (e: unknown) =>
  e instanceof ChainError && e.pallet
    ? `The blockchain refused it: ${e.pallet}.`
    : e instanceof Error
      ? e.message
      : String(e);

/** The code shown once, kept for this tab so a reload still shows the command. */
const codeStore = {
  key: (invite: string) => `cluster-console:join-code:${invite}`,
  get(invite: string): IssuedCode | null {
    try {
      const c = JSON.parse(sessionStorage.getItem(this.key(invite)) ?? 'null') as IssuedCode | null;
      return c && new Date(c.expires_at).getTime() > Date.now() ? c : null;
    } catch {
      return null;
    }
  },
  set(c: IssuedCode) {
    sessionStorage.setItem(this.key(c.invite_id), JSON.stringify(c));
  },
};

/**
 * The set-up step's two jobs, the same by the invite link and signed in: one
 * join code per machine, and the checks whenever they are due.
 */
export function useSetup({
  inv,
  signedIn,
  paused = false,
  issueCode,
  check,
  read,
  onError,
}: {
  inv: ProviderInvite | null | undefined;
  signedIn: boolean;
  /** The wallet is signing in: nothing is asked of the backend on the side. */
  paused?: boolean;
  issueCode: () => Promise<IssuedCode>;
  check: () => Promise<unknown>;
  read: () => Promise<void>;
  onError: (e: string) => void;
}) {
  const [code, setCode] = useState<IssuedCode | null>(null);
  const [checking, setChecking] = useState(false);
  const inviteId = inv?.id;

  useEffect(() => {
    setCode(inviteId ? codeStore.get(inviteId) : null);
  }, [inviteId]);
  const newCode = useCallback(async () => {
    try {
      const c = await issueCode();
      codeStore.set(c);
      setCode(c);
    } catch (e) {
      onError(`Cannot make a join code: ${message(e)}`);
    }
  }, [issueCode, onError]);
  const needsCode = !!inv && (inv.status === 'claimed' || inv.status === 'open') && !inv.machine && !paused;
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!needsCode || !inviteId || asked.current === inviteId || codeStore.get(inviteId)) return;
    asked.current = inviteId;
    void newCode();
  }, [needsCode, inviteId, newCode]);

  const checkedFor = useRef<string | null>(null);
  const notBefore = useRef(0);
  const runChecks = useCallback(async () => {
    setChecking(true);
    try {
      await check();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'checks_too_soon') {
        checkedFor.current = null;
        notBefore.current = Date.now() + TOO_SOON_MS;
      } else onError(`Cannot check the machine: ${message(e)}`);
    } finally {
      await read();
      setChecking(false);
    }
  }, [check, read, onError]);

  const m = inv?.machine;
  const live = inv?.status !== 'revoked' && inv?.status !== 'expired' && (inv?.join?.stage ?? 'none') === 'none';
  // The page reads every READ_EVERY, so Date.now() is fresh enough for a 20 s recheck.
  const due = live && !paused && checksDue(inv, Date.now(), signedIn);
  useEffect(() => {
    const at = m ? `${m.node_key}@${m.last_report_at}@${inv?.checks?.checked_at ?? ''}` : null;
    if (!due || checking || !at || checkedFor.current === at || Date.now() < notBefore.current) return;
    checkedFor.current = at;
    void runChecks();
  }, [due, checking, m, inv?.checks?.checked_at, runChecks]);

  return { code, newCode, checking, runChecks };
}

/** Calls `read` now and every READ_EVERY while `on`. */
export function usePolling(read: () => Promise<void>, on: boolean) {
  const tick = useRef(read);
  tick.current = read;
  useEffect(() => {
    if (!on) return;
    void tick.current();
    const t = setInterval(() => void tick.current(), READ_EVERY);
    return () => clearInterval(t);
  }, [on]);
}
