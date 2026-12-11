import { describe, expect, it } from 'vitest';

import type { ProviderMembership, SessionInfo } from '../api/types';

import {
  activeProvider,
  areaOf,
  hasNoMachines,
  isManager,
  loadProvider,
  loadRole,
  normalizeSession,
  roleAreas,
  saveProvider,
  saveRole,
  selectableProviders,
  showProviderSelector,
} from './role';

const op = (id: string) => ({ id, name: `Cere · ${id}`, url: `https://${id}` });
const team: ProviderMembership = { account: 'cere', name: 'Cere', operators: [op('verda'), op('nebius')] };
const team2: ProviderMembership = { account: 'acme', name: 'Acme', operators: [op('acme-io')] };
const self: ProviderMembership = { account: 'me', name: 'You', self: true, operators: [] };
const selfWithOps: ProviderMembership = { ...self, operators: [op('mine')] };

const manager = { roles: ['manager' as const], providers: [self] };
const managerAndMember = { roles: ['manager' as const], providers: [self, team] };
const memberOnly = { roles: [], providers: [self, team] };
const newWallet = { roles: [], providers: [self] };

describe('role landing', () => {
  it('shows the Role switch only to a manager', () => {
    expect(roleAreas(manager, null).switcher).toBe(true);
    expect(roleAreas(managerAndMember, null).switcher).toBe(true);
    expect(roleAreas(memberOnly, null).switcher).toBe(false);
    expect(roleAreas(newWallet, null).switcher).toBe(false);
  });

  it('gives every wallet a session with the Provider area: there is no dead end', () => {
    for (const w of [manager, memberOnly, newWallet, { roles: [] }, undefined, null]) {
      expect(roleAreas(w, null).provider).toBe(true);
    }
    expect(roleAreas(newWallet, null).home).toBe('provider');
    expect(roleAreas({ roles: [] }, 'manager').home).toBe('provider');
  });

  it('opens a non-manager in Provider whatever was used last', () => {
    expect(roleAreas(memberOnly, 'manager').home).toBe('provider');
    expect(roleAreas(memberOnly, null).home).toBe('provider');
  });

  it('opens a manager in the last role, Manager the first time', () => {
    expect(roleAreas(managerAndMember, null).home).toBe('manager');
    expect(roleAreas(managerAndMember, 'manager').home).toBe('manager');
    expect(roleAreas(managerAndMember, 'provider').home).toBe('provider');
    expect(roleAreas(manager, 'provider').home).toBe('provider');
  });

  it('says whether a wallet is a manager', () => {
    expect(isManager(memberOnly)).toBe(false);
    expect(isManager(manager)).toBe(true);
    expect(isManager(undefined)).toBe(false);
  });

  it('puts /provider paths in the Provider area', () => {
    expect(areaOf('/provider/nodes')).toBe('provider');
    expect(areaOf('/provider')).toBe('provider');
    expect(areaOf('/providers')).toBe('manager');
    expect(areaOf('/inference')).toBe('manager');
  });
});

describe('provider selector', () => {
  it('is hidden for one provider with operators, and for a wallet with only its own empty provider', () => {
    expect(showProviderSelector(managerAndMember)).toBe(false);
    expect(showProviderSelector(memberOnly)).toBe(false);
    expect(showProviderSelector(newWallet)).toBe(false);
    expect(showProviderSelector({ roles: [] })).toBe(false);
  });

  it('is shown when the wallet acts for more than one provider that has operators', () => {
    expect(showProviderSelector({ roles: [], providers: [self, team, team2] })).toBe(true);
    expect(showProviderSelector({ roles: [], providers: [selfWithOps, team] })).toBe(true);
  });

  it('hides the wallet own provider while it has no operators, and keeps it once it has', () => {
    expect(selectableProviders({ roles: [], providers: [self, team, team2] }).map((p) => p.account)).toEqual([
      'cere',
      'acme',
    ]);
    expect(selectableProviders({ roles: [], providers: [selfWithOps, team] }).map((p) => p.account)).toEqual([
      'me',
      'cere',
    ]);
  });

  it('falls back to the wallet own empty provider when it has nothing else', () => {
    expect(selectableProviders(newWallet).map((p) => p.account)).toEqual(['me']);
    expect(selectableProviders({ roles: [] })).toEqual([]);
  });

  it('shows the remembered provider while it is selectable, else the first', () => {
    const w = { roles: [], providers: [self, team, team2] };
    expect(activeProvider(w, 'acme')?.account).toBe('acme');
    expect(activeProvider(w, 'me')?.account).toBe('cere');
    expect(activeProvider(w, null)?.account).toBe('cere');
    expect(activeProvider({ roles: [] }, 'acme')).toBeNull();
  });
});

describe('empty state', () => {
  it('applies to a provider with no operators, and to no provider at all', () => {
    expect(hasNoMachines(activeProvider(newWallet, null))).toBe(true);
    expect(hasNoMachines(null)).toBe(true);
    expect(hasNoMachines(activeProvider(memberOnly, null))).toBe(false);
  });
});

describe('session from the backend', () => {
  it('reads a provider named by `id` as its account', () => {
    const old = {
      roles: [],
      providers: [{ id: 'cere', name: 'Cere', operators: [op('verda')] }],
    } as unknown as SessionInfo;
    expect(normalizeSession(old).providers?.[0].account).toBe('cere');
    expect(normalizeSession({ roles: [] } as unknown as SessionInfo).providers).toBeUndefined();
  });

  it('shows an operator by its cloud, without the provider prefix', () => {
    const named = {
      roles: [],
      providers: [{ account: 'cere', name: 'Cere', operators: [{ id: 'cere-verda', name: 'Cere · Verda', url: 'u' }] }],
    } as unknown as SessionInfo;
    expect(normalizeSession(named).providers?.[0].operators[0].name).toBe('Verda');
  });
});

describe('remembered role', () => {
  it('round-trips, and ignores junk or blocked storage', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(loadRole(() => store)).toBeNull();
    saveRole('provider', () => store);
    expect(loadRole(() => store)).toBe('provider');
    data.set('cluster-console.role', 'admin');
    expect(loadRole(() => store)).toBeNull();
    const blocked = () => {
      throw new Error('blocked');
    };
    expect(loadRole(blocked)).toBeNull();
    expect(() => saveRole('manager', blocked)).not.toThrow();
  });
});

describe('remembered provider', () => {
  it('round-trips, and survives blocked storage', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(loadProvider(() => store)).toBeNull();
    saveProvider('acme', () => store);
    expect(loadProvider(() => store)).toBe('acme');
    const blocked = () => {
      throw new Error('blocked');
    };
    expect(loadProvider(blocked)).toBeNull();
    expect(() => saveProvider('x', blocked)).not.toThrow();
  });
});
