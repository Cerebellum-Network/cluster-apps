import { useEffect, useState } from 'react';

import { explain, isUnauthorized } from '~/api/customer';
import { listAccounts, MAX_KEYS, readAccounts, type AdminAccount } from '~/api/accounts';
import { readPrices, type UnitPrices } from '~/api/prices';
import { config } from '~/config';
import { clearDelegation } from '~/session/delegation';

import { useDelegation } from './useDelegation';

/**
 * Why the accounts' emails are, or are not, on the page:
 *  - `off`: no Payment Service configured for this console;
 *  - `no-token`: no delegation token (the wallet did not give one, or it expired);
 *  - `loading`, `ok`, `error`: the read itself.
 */
export type AccountsState = 'off' | 'no-token' | 'loading' | 'ok' | 'error';

export interface Accounts {
  accounts: Map<string, AdminAccount> | null;
  /** The keys (hex, no 0x) the last answer covers: a key not in `accounts` and in here is not registered. */
  covered: ReadonlySet<string>;
  state: AccountsState;
  error: Error | null;
}

/** The Payment Service's accounts for `keys`, read again when the keys change. */
export function useAccounts(keys: string[]): Accounts {
  const d = useDelegation();
  const [accounts, setAccounts] = useState<Map<string, AdminAccount> | null>(null);
  const [covered, setCovered] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<AccountsState>('loading');
  const [error, setError] = useState<Error | null>(null);
  const joined = keys.join(',');

  useEffect(() => {
    if (!config.paymentUrl) return setState('off');
    if (!d) return setState('no-token');
    if (!joined) {
      setAccounts(new Map());
      setCovered(new Set());
      return setState('ok');
    }
    const ctl = new AbortController();
    setState((s) => (s === 'ok' ? s : 'loading'));
    readAccounts(config.paymentUrl, d.token, joined.split(','), ctl.signal)
      .then((m) => {
        setAccounts(m);
        setCovered(new Set(joined.split(',')));
        setError(null);
        setState('ok');
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        if (isUnauthorized(e)) return clearDelegation();
        setError(explain(e));
        setState('error');
      });
    return () => ctl.abort();
  }, [d, joined]);

  return { accounts: state === 'off' || state === 'no-token' ? null : accounts, covered, state, error };
}

/** The most registered accounts read for Customers: 20 pages of 100. */
export const MAX_REGISTERED = 2000;

export interface Registered {
  /** Every registered account read, newest first. */
  items: AdminAccount[];
  state: AccountsState;
  error: Error | null;
  /** More accounts are past MAX_REGISTERED: they are not on the page. */
  capped: boolean;
}

/**
 * Every registered account, read page by page up to MAX_REGISTERED, so
 * Customers can list, search and page them with their use in one table.
 */
export function useRegistered(): Registered {
  const d = useDelegation();
  const [out, setOut] = useState<Registered>({ items: [], state: 'loading', error: null, capped: false });

  useEffect(() => {
    if (!config.paymentUrl) return setOut({ items: [], state: 'off', error: null, capped: false });
    if (!d) return setOut({ items: [], state: 'no-token', error: null, capped: false });
    const base = config.paymentUrl;
    const ctl = new AbortController();
    setOut((o) => ({ ...o, state: o.state === 'ok' ? 'ok' : 'loading' }));
    (async () => {
      const items: AdminAccount[] = [];
      let cursor: string | null = null;
      do {
        const p = await listAccounts(base, d.token, cursor, MAX_KEYS, ctl.signal);
        items.push(...p.accounts);
        cursor = p.next_cursor;
      } while (cursor && items.length < MAX_REGISTERED);
      return { items, capped: cursor !== null };
    })()
      .then(({ items, capped }) => setOut({ items, state: 'ok', error: null, capped }))
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        if (isUnauthorized(e)) return clearDelegation();
        setOut((o) => ({ ...o, state: 'error', error: explain(e) }));
      });
    return () => ctl.abort();
  }, [d]);

  return out;
}

/** The cluster's unit prices from the Payment Service; null until read, or when it cannot be. */
export function usePrices(): { prices: UnitPrices | null; error: Error | null; off: boolean } {
  const [prices, setPrices] = useState<UnitPrices | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    if (!config.paymentUrl) return;
    const ctl = new AbortController();
    readPrices(config.paymentUrl, ctl.signal)
      .then((p) => {
        setPrices(p);
        setError(p ? null : new Error('the prices are not numbers'));
      })
      .catch((e: unknown) => !ctl.signal.aborted && setError(e instanceof Error ? e : new Error(String(e))));
    return () => ctl.abort();
  }, []);
  return { prices, error, off: !config.paymentUrl };
}
