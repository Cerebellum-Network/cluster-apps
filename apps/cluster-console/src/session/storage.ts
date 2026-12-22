/**
 * The backend session lives in localStorage, so a new tab or a restarted browser
 * is still signed in, until it expires (the backend's SESSION_TTL) or the person
 * signs out, which ends it in every tab. Never in a URL.
 */
const KEY = 'cluster-console.session';

export interface StoredSession {
  token: string;
  account: string;
  expiresAt: string;
}

export function loadStored(now: number = Date.now()): StoredSession | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredSession;
    if (!s.token || Date.parse(s.expiresAt) <= now) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function saveStored(s: StoredSession) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private mode or storage blocked: the session lasts until reload.
  }
}

export function clearStored() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
