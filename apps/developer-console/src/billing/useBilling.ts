// Billing data hooks. billing-console uses @tanstack/react-query; the developer
// console does not depend on it, so these are plain useState/useEffect loaders
// with the same surface (data / loading / error / reload). They key off the
// connected wallet's hex public key (`useAccount().account`), normalized to the
// lowercase-no-0x form payment-service expects, and call
// payment-service as that wallet (`useSession().delegation`).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { useAccount } from '~/hooks';
import { useSession } from '~/wallet/session';
import {
  paymentApi,
  normalizeAccount,
  accountLoadError,
  type Account,
  type Payment,
  type PaymentApi,
  type Prices,
  type Statement,
  type TransactionType,
} from './api';
import type { CustomPlan, Plan, Trials } from './plans';
import { billingConfig } from './billingConfig';
import { turnstileToken } from './turnstile';
import { registrationRefusal, shouldRegister } from './register';
import { resourceState } from './resourceState';
import { FUNDING_POLL_MS, pendingDeposits, shouldPollFunding } from './accountBar';

export interface Loadable<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** A load of the current account has finished and none is running: `data` is that account's. */
  settled: boolean;
  reload: () => void;
}

/** payment-service as the connected wallet; a new wallet is a new client (and a refetch). */
export function usePaymentApi(): PaymentApi {
  const { delegation } = useSession();
  return useMemo(() => paymentApi(delegation), [delegation]);
}

/**
 * Run `load(api, account)` whenever the account or the wallet changes, plus on
 * `reload()`; `key` names what else `load` reads (a filter, a cursor), so a new
 * key loads again — and drops the old key's data at once, so another filter's
 * rows never show under this one while it loads. A reload keeps them.
 */
function useAccountResource<T>(load: (api: PaymentApi, account: string) => Promise<T>, key = ''): Loadable<T> {
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const api = usePaymentApi();

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  // The key `data` belongs to; another key's data is not shown (state adjusted while rendering).
  const [dataKey, setDataKey] = useState(key);
  if (dataKey !== key) {
    setDataKey(key);
    setData(null);
  }

  useEffect(() => {
    if (!pubkey) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    load(api, pubkey)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Something went wrong.');
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setLoadedFor(`${pubkey}|${key}`);
        }
      });
    return () => {
      cancelled = true;
    };
    // `load` is a module function or reads only what `key` names; pubkey + api + key + tick drive refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubkey, api, tick, key]);

  const current = dataKey === key ? data : null;
  // Settled for this account and this key: a new key's empty start is "loading", not "none".
  // A background refetch keeps `data` and stays settled: only the first load of a key is "loading".
  const state = resourceState(loading, !!pubkey, loadedFor, `${pubkey}|${key}`);
  return { data: current, loading: state.loading, error, settled: state.settled, reload };
}

const loadStatements = (api: PaymentApi, a: string) => api.statements(a);
const loadBalance = (api: PaymentApi, a: string) => api.balance(a);
const loadAccount = (api: PaymentApi, a: string) => api.account(a);
const loadPayments = (api: PaymentApi, a: string) => api.payments(a);

/**
 * One load shared by every component that reads it: the header's plan badge,
 * the account menu and the page all show the same account (or catalogue) from
 * a single request, and a reload refetches it once for all of them. Keyed by
 * what it is loaded for (the account and the wallet client); a new key drops
 * the old data and loads again. A component mounting after `staleMs` reads it
 * again in the background (a page opened later shows the balance as it is now).
 */
interface Shared<T> {
  key: string | null;
  data: T | null;
  error: string | null;
  loading: boolean;
  loadedFor: string | null;
}

const rawError = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** `describe` turns a failed load into what the page says. */
function sharedLoader<T>(staleMs: number, describe: (e: unknown) => string = rawError) {
  let snap: Shared<T> = { key: null, data: null, error: null, loading: false, loadedFor: null };
  let load: (() => Promise<T>) | null = null;
  let seq = 0;
  let loadedAt = 0;
  const subs = new Set<() => void>();
  const set = (next: Partial<Shared<T>>) => {
    snap = { ...snap, ...next };
    subs.forEach((f) => f());
  };
  const run = () => {
    if (!load || snap.key == null) return;
    const mine = ++seq;
    const key = snap.key;
    set({ loading: true, error: null });
    load().then(
      (data) => {
        if (mine !== seq) return;
        loadedAt = Date.now();
        set({ data, loading: false, loadedFor: key });
      },
      (e: unknown) => mine === seq && set({ error: describe(e), loading: false, loadedFor: key }),
    );
  };
  return {
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    get: () => snap,
    /** Load for `key` unless that load is already there (and fresh) or under way. */
    use(key: string | null, loader: () => Promise<T>) {
      load = loader;
      if (key === snap.key) {
        if (key != null && !snap.loading && Date.now() - loadedAt > staleMs) run();
        return;
      }
      seq++; // an answer for the old key is dropped
      snap = { key, data: null, error: null, loading: false, loadedFor: null };
      if (key == null) subs.forEach((f) => f());
      else run();
    },
    reload: run,
    /** Load again as if for the first time: what was read so far says nothing about the account as it is now. */
    restart() {
      set({ data: null, loadedFor: null });
      run();
    },
  };
}

const profileStore = sharedLoader<Account | null>(15_000, accountLoadError);
const balanceStore = sharedLoader<number | null>(15_000);
const paymentsStore = sharedLoader<Payment[]>(15_000);
const statementsStore = sharedLoader<Statement[] | null>(15_000);
const plansStore = sharedLoader<Awaited<ReturnType<PaymentApi['plans']>>>(5 * 60_000);

/**
 * Tell every profile on screen (the header's plan badge, the account menu, the
 * page) that the account changed (a plan moved, a card was saved): the shared
 * account is read again, once.
 */
export const notifyProfileChanged = (): void => profileStore.reload();

/**
 * The account's money moved (a deposit landed): the balance, the payments and
 * the account are read again, once for everything on screen.
 */
export const notifyFundsChanged = (): void => {
  balanceStore.reload();
  paymentsStore.reload();
  profileStore.reload();
};

/**
 * The account was just registered and got its sign-up credit: the balance and
 * payments read before it existed are dropped, not kept on screen, so $0 is
 * never shown as final before the credit's payment has been read.
 */
const notifyRegistered = (): void => {
  balanceStore.restart();
  paymentsStore.restart();
  profileStore.reload();
};

/** A shared store's load for the connected account (and wallet client). */
function useSharedAccount<T>(
  store: ReturnType<typeof sharedLoader<T>>,
  load: (api: PaymentApi, account: string) => Promise<T>,
  none: T,
): Loadable<T> {
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const api = usePaymentApi();
  const { delegation } = useSession();
  const key = pubkey ? `${pubkey}|${delegation ? 'signed' : 'anon'}` : null;
  useEffect(() => {
    if (pubkey) store.use(key, () => load(api, pubkey));
    else store.use(null, () => Promise.resolve(none));
    // `store`, `load` and `none` are module constants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, api, pubkey]);
  const snap = useSyncExternalStore(store.subscribe, store.get, store.get);
  const mine = snap.key === key;
  const state = resourceState(mine && snap.loading, !!pubkey, mine ? snap.loadedFor : null, key ?? '');
  return {
    data: mine ? snap.data : null,
    loading: state.loading,
    error: mine ? snap.error : null,
    settled: state.settled,
    reload: store.reload,
  };
}

/** The payment-service account; null data when it is not registered yet (distinct from "loading"). */
export const useProfile = (): Loadable<Account | null> => useSharedAccount(profileStore, loadAccount, null);

/** The active on-chain deposit in USD; null data for an account not registered yet. Shared like the account. */
export const useBalance = (): Loadable<number | null> => useSharedAccount(balanceStore, loadBalance, null);

/** The account's payments and credits, newest first. Shared like the account. */
export const usePayments = (): Loadable<Payment[]> => useSharedAccount(paymentsStore, loadPayments, []);

/**
 * The account's months, newest first (Charged, Top-ups, the open month's
 * estimate); null data while the service doesn't serve statements yet. Shared
 * like the account.
 */
export const useStatements = (): Loadable<Statement[] | null> =>
  useSharedAccount(statementsStore, loadStatements, null);

/** The deposits `useFundingWatch` gave up on, by payment id: still under way after the whole window. */
let lateDeposits: ReadonlySet<string> = new Set();
const lateSubs = new Set<() => void>();
const setLateDeposits = (ids: string[]) => {
  lateDeposits = new Set(ids);
  lateSubs.forEach((f) => f());
};
const subscribeLate = (f: () => void) => {
  lateSubs.add(f);
  return () => {
    lateSubs.delete(f);
  };
};
const getLate = () => lateDeposits;
export const useLateDeposits = (): ReadonlySet<string> => useSyncExternalStore(subscribeLate, getLate, getLate);

/**
 * While a credit or top-up is on its way to the balance (its deposit queued,
 * signed or in a block), read the balance, payments and account every
 * FUNDING_POLL_MS, until those deposits have been watched for
 * FUNDING_GIVE_UP_MS; then they are late (`useLateDeposits`). Only time the
 * tab is visible counts, and a tab visible again reads at once (a late deposit
 * may have landed meanwhile). Mounted once, in the app shell.
 */
export function useFundingWatch(): void {
  const payments = usePayments();
  const latest = useRef(payments.data);
  latest.current = payments.data;
  // A new deposit under way starts the window again.
  const pendingKey = pendingDeposits(payments.data)
    .map((p) => p.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!pendingKey) return;
    const pending = pendingKey.split(',');
    let watchedMs = 0;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      watchedMs += FUNDING_POLL_MS;
      if (shouldPollFunding(latest.current, watchedMs)) return notifyFundsChanged();
      window.clearInterval(t);
      setLateDeposits(pending);
    }, FUNDING_POLL_MS);
    const onVisible = () => {
      if (!document.hidden) notifyFundsChanged();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pendingKey]);
}

/**
 * Registrations in flight, by account: the app shell and Billing both ask, and
 * one request (one browser check, one sign-up credit) serves both.
 */
const registering = new Map<string, Promise<unknown>>();

/**
 * Register the connected account in payment-service the first time it shows up
 * unregistered (profile loaded as null), then read the account, its balance and
 * its payments again for every page (registration grants the sign-up credit) —
 * so a top-up doesn't fail with not_registered and the credit shows at once. Registration records the configured billing terms version
 * and the wallet's verified email. `register` is an upsert; this fires once per
 * account, and a failure lets a later load retry rather than looping.
 */
export function useEnsureRegistered(profile: Loadable<Account | null>): { refused: string | null } {
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const { email } = useSession();
  const api = usePaymentApi();
  const registeredFor = useRef<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const { settled, error, data, reload } = profile;
  useEffect(() => {
    const terms = billingConfig.termsVersion;
    if (!pubkey || !terms || !shouldRegister({ settled, error, data }, pubkey, terms, registeredFor.current)) return;
    registeredFor.current = pubkey;
    setRefused(null);
    let once = registering.get(pubkey);
    if (!once) {
      once = turnstileToken(billingConfig.turnstileSiteKey)
        .then((token) => api.register(pubkey, terms, email, token))
        .finally(() => registering.delete(pubkey));
      registering.set(pubkey, once);
    }
    once.then(
      () => {
        notifyRegistered();
        if (reload !== profileStore.reload) reload();
      },
      (e: unknown) => {
        registeredFor.current = null; // deps unchanged → no re-run now; a later reload retries
        // Say why (no new accounts, or the browser check failed), instead of a top-up failing later with not_registered.
        const why = registrationRefusal(e, SIGNUPS_CLOSED);
        if (why) setRefused(why);
      },
    );
  }, [pubkey, settled, error, data, reload, api, email]);
  return { refused };
}

/**
 * The cluster's unit prices (GET /v1/prices, public), read once a page; null
 * data while the service doesn't serve them yet.
 */
export function usePrices(): Loadable<Prices | null> {
  const api = usePaymentApi();
  const [state, setState] = useState<{ data: Prices | null; error: string | null; settled: boolean }>({
    data: null,
    error: null,
    settled: false,
  });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, settled: false }));
    api.prices().then(
      (data) => !cancelled && setState({ data, error: null, settled: true }),
      (e: unknown) =>
        !cancelled &&
        setState((s) => ({ ...s, error: e instanceof Error ? e.message : 'Something went wrong.', settled: true })),
    );
    return () => {
      cancelled = true;
    };
  }, [api, tick]);
  return { ...state, loading: !state.settled, reload };
}

/** What a refused sign-up (409 sold_out) says. */
export const SIGNUPS_CLOSED =
  'This cluster takes no new accounts right now, so billing can’t be set up for this account. Try again later.';

/**
 * Top-ups and charges a page at a time (the service's 50), newest first, by
 * `type` (all when null). The service pages forward by cursor, so the pages
 * already seen keep their cursors for Previous; a new filter starts again.
 */
export function useTransactions(type: TransactionType | null) {
  const [cursors, setCursors] = useState<{ type: TransactionType | null; stack: (string | undefined)[] }>({
    type,
    stack: [undefined],
  });
  // A new filter starts at its first page, and so does coming back to one: the
  // pages are forgotten on every switch (state adjusted while rendering).
  if (cursors.type !== type) setCursors({ type, stack: [undefined] });
  const stack = cursors.type === type ? cursors.stack : [undefined];
  const cursor = stack[stack.length - 1];
  const page = useAccountResource(
    (api, a) => api.transactions(a, type ?? undefined, cursor),
    `${type ?? 'all'}|${cursor ?? ''}`,
  );
  const next = page.data?.next_cursor ?? null;
  return {
    page,
    /** 0-based. */
    index: stack.length - 1,
    hasNext: !page.loading && !!next,
    hasPrevious: stack.length > 1,
    next: () => next && setCursors({ type, stack: [...stack, next] }),
    previous: () => stack.length > 1 && setCursors({ type, stack: stack.slice(0, -1) }),
  };
}

/**
 * The public plan catalogue, shared like the account: not tied to the account
 * (the catalogue is public), so it loads once per page and on `reload()`.
 */
export function usePlans(): Loadable<Plan[]> & { trials: Trials | null; custom: CustomPlan[] | null } {
  const api = usePaymentApi();
  const key = billingConfig.paymentUrl ? String(billingConfig.paymentUrl) : null;
  useEffect(() => {
    if (key) plansStore.use(key, () => api.plans());
  }, [key, api]);
  const snap = useSyncExternalStore(plansStore.subscribe, plansStore.get, plansStore.get);
  const mine = snap.key === key;
  const c = mine ? snap.data : null;
  const state = resourceState(mine && snap.loading, !!key, mine ? snap.loadedFor : null, key ?? '');
  return {
    data: c?.plans ?? null,
    loading: state.loading,
    error: snap.error,
    settled: state.settled,
    reload: plansStore.reload,
    trials: c?.trials ?? null,
    custom: c?.custom ?? null,
  };
}
