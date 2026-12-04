/**
 * Sessions live in sessionStorage: a bearer for this tab, gone when the tab
 * closes, and never in a URL. The console's own session has one key; each
 * Inference Operator the wallet signed in to has its own.
 */
const KEY = 'cluster-console.session';
const operatorKey = (operatorId: string) => `cluster-console.operator.${operatorId}`;

export interface StoredSession {
  token: string;
  account: string;
  expiresAt: string;
}

/** The part of `Storage` used here, so tests can pass a plain object. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const defaultStore = (): KeyValueStore => window.sessionStorage;

function load(key: string, now: number, store: () => KeyValueStore): StoredSession | null {
  try {
    const s0 = store();
    const raw = s0.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredSession;
    if (!s.token || Date.parse(s.expiresAt) <= now) {
      s0.removeItem(key);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

function save(key: string, s: StoredSession, store: () => KeyValueStore) {
  try {
    store().setItem(key, JSON.stringify(s));
  } catch {
    // Private mode or storage blocked: the session lasts until reload.
  }
}

function clear(key: string, store: () => KeyValueStore) {
  try {
    store().removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

export const loadStored = (now: number = Date.now(), store: () => KeyValueStore = defaultStore) =>
  load(KEY, now, store);
export const clearStored = (store: () => KeyValueStore = defaultStore) => clear(KEY, store);

export const loadOperatorStored = (id: string, now: number = Date.now(), store: () => KeyValueStore = defaultStore) =>
  load(operatorKey(id), now, store);
export const saveOperatorStored = (id: string, s: StoredSession, store: () => KeyValueStore = defaultStore) =>
  save(operatorKey(id), s, store);
export const clearOperatorStored = (id: string, store: () => KeyValueStore = defaultStore) =>
  clear(operatorKey(id), store);

/**
 * Stores a console session. Operator sessions belong to the wallet that made
 * them, so they are cleared unless the stored console session is for the same
 * account (a different wallet in the same tab, or none left to vouch for them).
 */
export function saveStoredFor(
  s: StoredSession,
  now: number = Date.now(),
  store: () => Storage = () => window.sessionStorage,
) {
  const prev = load(KEY, now, store);
  if (prev?.account !== s.account) clearAllOperatorStored(store);
  save(KEY, s, store);
}

/** Signing out, or losing the console session, ends every operator session too. */
export function clearAllOperatorStored(store: () => Storage = () => window.sessionStorage) {
  try {
    const s = store();
    const prefix = operatorKey('');
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(prefix)) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
  } catch {
    // Nothing to clear.
  }
}
