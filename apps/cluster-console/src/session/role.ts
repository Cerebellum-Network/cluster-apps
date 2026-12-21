import { cloudName } from '~/api/cloudName';
import type { ProviderMembership, SessionInfo } from '~/api/types';

export type Area = 'manager' | 'provider';

export const MANAGER_HOME = '/';
export const PROVIDER_HOME = '/provider/overview';
export const homeOf = (a: Area) => (a === 'provider' ? PROVIDER_HOME : MANAGER_HOME);

type Roles = Pick<SessionInfo, 'roles' | 'providers'> | null | undefined;

export const isManager = (info: Roles): boolean => !!info?.roles.includes('manager');
export const providersOf = (info: Roles): ProviderMembership[] => info?.providers ?? [];

/** The area a path belongs to. */
export const areaOf = (pathname: string): Area =>
  pathname === '/provider' || pathname.startsWith('/provider/') ? 'provider' : 'manager';

/**
 * The areas a wallet may use, and the one the app opens in. Every wallet may
 * use Provider; Manager only a manager does, and the Role switch is for that
 * wallet alone. It opens in the area used last; the first time, Manager if it
 * is a manager, else Provider.
 */
export function roleAreas(info: Roles, last: Area | null) {
  const manager = isManager(info);
  const home: Area = manager ? (last ?? 'manager') : 'provider';
  return { manager, provider: true, switcher: manager, home };
}

/** A session from an older backend names a provider's account `id`; the console reads `account`. */
export function normalizeSession(info: SessionInfo): SessionInfo {
  if (!info.providers) return info;
  return {
    ...info,
    providers: info.providers.map((p) => {
      const old = p as ProviderMembership & { id?: string };
      return {
        ...p,
        account: p.account ?? old.id ?? '',
        operators: (p.operators ?? []).map((o) => ({ ...o, name: cloudName(o.name ?? o.id) })),
      };
    }),
  };
}

/**
 * The providers the wallet can pick between in the Provider area: those with
 * operators. The wallet's own provider with no operators is hidden while it
 * has a team provider that does; a wallet with nothing else keeps its own, as
 * the empty state ("No machines yet").
 */
export function selectableProviders(info: Roles): ProviderMembership[] {
  const all = providersOf(info);
  const withOperators = all.filter((p) => p.operators.length > 0);
  if (withOperators.length > 0) return withOperators;
  const self = all.find((p) => p.self);
  return self ? [self] : [];
}

/** The selector is shown only when the wallet acts for more than one provider that has operators. */
export const showProviderSelector = (info: Roles): boolean =>
  providersOf(info).filter((p) => p.operators.length > 0).length > 1;

/** The provider the Provider pages show: the remembered one if still selectable, else the first. */
export function activeProvider(info: Roles, remembered: string | null): ProviderMembership | null {
  const list = selectableProviders(info);
  return list.find((p) => p.account === remembered) ?? list[0] ?? null;
}

/** A provider with no operators: nothing to list, so "No machines yet" and the wallet's key. */
export const hasNoMachines = (p: ProviderMembership | null): boolean => !p || p.operators.length === 0;

const KEY = 'cluster-console.role';

export function loadRole(store: () => Pick<Storage, 'getItem'> = () => window.localStorage): Area | null {
  try {
    const v = store().getItem(KEY);
    return v === 'manager' || v === 'provider' ? v : null;
  } catch {
    return null;
  }
}

export function saveRole(a: Area, store: () => Pick<Storage, 'setItem'> = () => window.localStorage) {
  try {
    store().setItem(KEY, a);
  } catch {
    // Storage blocked: the app opens in the default role next time.
  }
}

const PROVIDER_KEY = 'cluster-console.provider';

export function loadProvider(store: () => Pick<Storage, 'getItem'> = () => window.localStorage): string | null {
  try {
    return store().getItem(PROVIDER_KEY);
  } catch {
    return null;
  }
}

export function saveProvider(account: string, store: () => Pick<Storage, 'setItem'> = () => window.localStorage) {
  try {
    store().setItem(PROVIDER_KEY, account);
  } catch {
    // Storage blocked: the first provider is used next time.
  }
}
