import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  listTransactions,
  readCustomer,
  readLimits,
  type AccountLimits,
  type Balance,
  type CustomerAccount,
  type TransactionsPage,
} from '~/api/customer';
import { config } from '~/config';
import { loadDelegation } from '~/session/delegation';
import { useSession } from '~/session/SessionProvider';

import type { AccountsState } from './useAccounts';

/** How to call the Payment Service as the manager, or why it cannot be. */
export function usePayment(): { call: { baseUrl: string; token: string } | null; state: 'off' | 'no-token' | 'ok' } {
  const { info } = useSession();
  return useMemo(() => {
    if (!config.paymentUrl) return { call: null, state: 'off' as const };
    const d = loadDelegation(info?.account);
    if (!d) return { call: null, state: 'no-token' as const };
    return { call: { baseUrl: config.paymentUrl, token: d.token }, state: 'ok' as const };
  }, [info?.account]);
}

export interface Customer {
  /** null: not registered. */
  account: CustomerAccount | null;
  limits: AccountLimits | null;
  state: AccountsState;
  /** The account's read failed. */
  error: Error | null;
  /** The account was read and its limits were not. */
  limitsError: Error | null;
  /** After a change: read both again. */
  reload: () => void;
  /** A change's answer: the limits as they are now. */
  setLimits: (l: AccountLimits) => void;
}

/** One customer's account and limits from the Payment Service. */
export function useCustomer(key: string | null): Customer {
  const pay = usePayment();
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [limits, setLimits] = useState<AccountLimits | null>(null);
  const [state, setState] = useState<AccountsState>('loading');
  const [error, setError] = useState<Error | null>(null);
  const [limitsError, setLimitsError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (pay.state !== 'ok' || !pay.call) return setState(pay.state);
    if (!key) {
      setAccount(null);
      setLimits(null);
      return setState('ok');
    }
    const ctl = new AbortController();
    const c = { ...pay.call, signal: ctl.signal };
    setState((s) => (s === 'ok' ? s : 'loading'));
    readCustomer(c, key)
      .then(async (a) => {
        setAccount(a);
        setError(null);
        setState('ok');
        // An account that is not registered has no limits to read; a failed
        // read of them leaves the account on the page.
        if (!a) return setLimits(null);
        try {
          setLimits(await readLimits(c, key));
          setLimitsError(null);
        } catch (e) {
          if (ctl.signal.aborted) return;
          setLimits(null);
          setLimitsError(e instanceof Error ? e : new Error(String(e)));
        }
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        setState('error');
      });
    return () => ctl.abort();
  }, [pay, key, tick]);

  return {
    account,
    limits,
    state,
    error,
    limitsError,
    reload: useCallback(() => setTick((t) => t + 1), []),
    setLimits,
  };
}

export interface Transactions {
  page: TransactionsPage | null;
  state: AccountsState;
  error: Error | null;
  /** 0-based. */
  index: number;
  next: (() => void) | null;
  prev: (() => void) | null;
}

/** A customer's transactions, a page at a time; a new filter starts from the newest. */
export function useTransactions(key: string | null, type: 'topup' | 'charge' | null): Transactions {
  const pay = usePayment();
  // The cursors of the pages read so far; the first page has none.
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [page, setPage] = useState<TransactionsPage | null>(null);
  const [state, setState] = useState<AccountsState>('loading');
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => setCursors([null]), [key, type]);
  const cursor = cursors[cursors.length - 1];

  useEffect(() => {
    if (pay.state !== 'ok' || !pay.call) return setState(pay.state);
    if (!key) return setState('ok');
    const ctl = new AbortController();
    setState('loading');
    listTransactions({ ...pay.call, signal: ctl.signal }, key, { type: type ?? undefined, cursor })
      .then((p) => {
        setPage(p);
        setError(null);
        setState('ok');
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        setState('error');
      });
    return () => ctl.abort();
  }, [pay, key, type, cursor]);

  const nextCursor = page?.next_cursor ?? null;
  return {
    page,
    state,
    error,
    index: cursors.length - 1,
    next: nextCursor && state === 'ok' ? () => setCursors((cs) => [...cs, nextCursor]) : null,
    prev: cursors.length > 1 ? () => setCursors((cs) => cs.slice(0, -1)) : null,
  };
}

/** A deposit as read: the balance, null when there is none to show, or the read's error. */
export type Deposit = { balance: Balance | null } | { error: Error };

const DEPOSIT_READS_AT_ONCE = 5;

/**
 * The deposits of `keys` (the registered accounts on the page shown), read
 * one account at a time, a few at once, and kept while the page changes.
 */
export function useDeposits(keys: string[]): Map<string, Deposit> {
  const pay = usePayment();
  const [deposits, setDeposits] = useState<Map<string, Deposit>>(new Map());
  const joined = keys.join(',');

  useEffect(() => {
    if (pay.state !== 'ok' || !pay.call || !joined) return;
    const call = pay.call;
    const todo = joined.split(',').filter((k) => !deposits.has(k));
    if (!todo.length) return;
    const ctl = new AbortController();
    let i = 0;
    const worker = async () => {
      while (i < todo.length && !ctl.signal.aborted) {
        const k = todo[i++];
        let d: Deposit;
        try {
          const a = await readCustomer({ ...call, signal: ctl.signal }, k);
          d = { balance: a?.balance ?? null };
        } catch (e) {
          if (ctl.signal.aborted) return;
          d = { error: e instanceof Error ? e : new Error(String(e)) };
        }
        setDeposits((m) => new Map(m).set(k, d));
      }
    };
    void Promise.all(Array.from({ length: Math.min(DEPOSIT_READS_AT_ONCE, todo.length) }, worker));
    return () => ctl.abort();
    // `deposits` is read only to skip what is known; a new read must not restart the loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pay, joined]);

  return deposits;
}
