import { describe, expect, it } from 'vitest';

import { areaOf, isManager, isProvider, loadRole, roleAreas, saveRole } from './role';

const provider = { id: 'cere', name: 'Cere', operators: [{ id: 'verda', name: 'Cere · Verda', url: 'https://v' }] };
const manager = { roles: ['manager' as const] };
const both = { roles: ['manager' as const], providers: [provider] };
const providerOnly = { roles: [], providers: [provider] };

describe('role switcher', () => {
  it('is shown only to a wallet with both roles', () => {
    expect(roleAreas(both, null).switcher).toBe(true);
    expect(roleAreas(manager, null).switcher).toBe(false);
    expect(roleAreas(providerOnly, null).switcher).toBe(false);
    expect(roleAreas({ roles: [], providers: [] }, null).switcher).toBe(false);
  });

  it('opens a one-role wallet in its role, whatever was used last', () => {
    expect(roleAreas(manager, 'provider').home).toBe('manager');
    expect(roleAreas(providerOnly, 'manager').home).toBe('provider');
  });

  it('opens a wallet with both roles in the one used last, manager by default', () => {
    expect(roleAreas(both, 'provider').home).toBe('provider');
    expect(roleAreas(both, 'manager').home).toBe('manager');
    expect(roleAreas(both, null).home).toBe('manager');
  });

  it('says which role a wallet has', () => {
    expect(isManager(providerOnly)).toBe(false);
    expect(isProvider(manager)).toBe(false);
    expect(isProvider(undefined)).toBe(false);
  });

  it('puts /provider paths in the Provider area', () => {
    expect(areaOf('/provider/nodes')).toBe('provider');
    expect(areaOf('/provider')).toBe('provider');
    expect(areaOf('/providers')).toBe('manager');
    expect(areaOf('/inference')).toBe('manager');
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
