import type { ProviderMembership, SessionInfo } from '~/api/types';

export type Area = 'manager' | 'provider';

export const MANAGER_HOME = '/';
export const PROVIDER_HOME = '/provider/nodes';
export const homeOf = (a: Area) => (a === 'provider' ? PROVIDER_HOME : MANAGER_HOME);

type Roles = Pick<SessionInfo, 'roles' | 'providers'> | null | undefined;

export const isManager = (info: Roles): boolean => !!info?.roles.includes('manager');
export const providersOf = (info: Roles): ProviderMembership[] => info?.providers ?? [];
export const isProvider = (info: Roles): boolean => providersOf(info).length > 0;

/** The area a path belongs to. */
export const areaOf = (pathname: string): Area =>
  pathname === '/provider' || pathname.startsWith('/provider/') ? 'provider' : 'manager';

/**
 * The areas a wallet may use, and the one the app opens in. The Role switch is
 * for a wallet with both roles; a wallet with one opens in it, and the area used
 * last is remembered for a wallet with both.
 */
export function roleAreas(info: Roles, last: Area | null) {
  const manager = isManager(info);
  const provider = isProvider(info);
  const home: Area | null =
    manager && provider ? (last ?? 'manager') : provider ? 'provider' : manager ? 'manager' : null;
  return { manager, provider, switcher: manager && provider, home };
}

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
