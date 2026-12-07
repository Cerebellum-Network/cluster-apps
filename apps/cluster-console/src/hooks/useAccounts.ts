import { useCallback, useEffect, useState } from 'react';

import { listAccounts, readAccounts, type AdminAccount } from '~/api/accounts';
import { config } from '~/config';
import { loadDelegation } from '~/session/delegation';
import { useSession } from '~/session/SessionProvider';

/**
 * Why the accounts' emails are, or are not, on the page:
 *  - `off`: no Payment Service configured for this console;
 *  - `no-token`: no delegation token (the wallet did not give one, or it expired);
 *  - `loading`, `ok`, `error`: the read itself.
 */
export type AccountsState = 'off' | 'no-token' | 'loading' | 'ok' | 'error';

export interface Accounts {
  accounts: Map<string, AdminAccount> | null;
  state: AccountsState;
  error: Error | null;
}

/** The Payment Service's accounts for `keys`, read again when the keys change. */
export function useAccounts(keys: string[]): Accounts {
  const { info } = useSession();
  const [accounts, setAccounts] = useState<Map<string, AdminAccount> | null>(null);
  const [state, setState] = useState<AccountsState>('loading');
  const [error, setError] = useState<Error | null>(null);
  const joined = keys.join(',');

  useEffect(() => {
    if (!config.paymentUrl) return setState('off');
    const d = loadDelegation(info?.account);
    if (!d) return setState('no-token');
    if (!joined) {
      setAccounts(new Map());
      return setState('ok');
    }
    const ctl = new AbortController();
    setState((s) => (s === 'ok' ? s : 'loading'));
    readAccounts(config.paymentUrl, d.token, joined.split(','), ctl.signal)
      .then((m) => {
        setAccounts(m);
        setError(null);
        setState('ok');
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        setState('error');
      });
    return () => ctl.abort();
  }, [info?.account, joined]);

  return { accounts: state === 'off' || state === 'no-token' ? null : accounts, state, error };
}

export interface AccountList {
  /** Every registered account read so far, newest first. */
  items: AdminAccount[];
  state: AccountsState;
  error: Error | null;
  /** More accounts are past what was read. */
  more: boolean;
  loadMore: () => void;
}

/** Every registered account, a page at a time, newest first. */
export function useAccountList(pageSize = 50): AccountList {
  const { info } = useSession();
  const [items, setItems] = useState<AdminAccount[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<AccountsState>('loading');
  const [error, setError] = useState<Error | null>(null);
  const [want, setWant] = useState<string | null>(null);

  useEffect(() => {
    if (!config.paymentUrl) return setState('off');
    const d = loadDelegation(info?.account);
    if (!d) return setState('no-token');
    const ctl = new AbortController();
    setState('loading');
    listAccounts(config.paymentUrl, d.token, want, pageSize, ctl.signal)
      .then((p) => {
        setItems((prev) => (want ? [...prev, ...p.accounts] : p.accounts));
        setCursor(p.next_cursor);
        setMore(p.next_cursor !== null);
        setError(null);
        setState('ok');
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        setState('error');
      });
    return () => ctl.abort();
  }, [info?.account, want, pageSize]);

  const loadMore = useCallback(() => setWant(cursor), [cursor]);
  return { items, state, error, more, loadMore };
}
