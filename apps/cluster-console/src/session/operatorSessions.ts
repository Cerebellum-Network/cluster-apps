import { ConsoleApi } from '../api/client';
import type { Operator, OperatorSessionInfo } from '../api/operators';
import type { OperatorOutcome } from '../api/signIn';

import {
  clearOperatorStored,
  loadOperatorStored,
  saveOperatorStored,
  type KeyValueStore,
  type StoredSession,
} from './storage';

const trim = (v: string) => v.replace(/\/$/, '');

/**
 * The wallet's sessions with the Inference Operators, one token per operator id,
 * kept like the console session: in sessionStorage, dropped at expiry. A client
 * reads its token per call, so a sign-in takes effect at once, and one operator's
 * token is never sent to another.
 */
export class OperatorSessions {
  private readonly tokens = new Map<string, string>();
  private readonly failures = new Map<string, unknown>();
  private readonly clients = new Map<string, { url: string; api: ConsoleApi }>();

  constructor(
    private readonly store?: () => KeyValueStore,
    private readonly fetchImpl?: typeof fetch,
    private readonly now: () => number = Date.now,
  ) {}

  /** The stored session of an operator that is still valid, or null. */
  session(id: string): StoredSession | null {
    return loadOperatorStored(id, this.now(), this.store);
  }

  token(id: string): string | null {
    const s = this.session(id);
    if (!s) {
      this.tokens.delete(id);
      return null;
    }
    return this.tokens.get(id) ?? s.token;
  }

  signedIn(id: string): boolean {
    return this.token(id) !== null;
  }

  adopt(id: string, s: OperatorSessionInfo) {
    if (!s.session) return;
    this.failures.delete(id);
    this.tokens.set(id, s.session);
    saveOperatorStored(id, { token: s.session, account: s.account, expiresAt: s.expires_at }, this.store);
  }

  /** Why the last sign-in to this operator did not give a session (it was down, or it refused), if so. */
  failure(id: string): unknown {
    return this.failures.get(id) ?? null;
  }

  fail(id: string, error: unknown) {
    this.failures.set(id, error);
  }

  /** What `signOnce` got from each operator: sessions are kept, failures are remembered for "Sign in again". */
  record(outcomes: OperatorOutcome[]) {
    for (const o of outcomes) {
      if (o.result.ok) this.adopt(o.op.id, o.result.info);
      else this.fail(o.op.id, o.result.error);
    }
  }

  drop(id: string) {
    this.tokens.delete(id);
    this.failures.delete(id);
    clearOperatorStored(id, this.store);
  }

  /** The console API client pointed at this operator, with this operator's token. */
  api(op: Operator): ConsoleApi {
    const url = trim(op.url);
    const have = this.clients.get(op.id);
    if (have && have.url === url) return have.api;
    const api = new ConsoleApi(url, () => this.token(op.id), this.fetchImpl);
    this.clients.set(op.id, { url, api });
    return api;
  }
}
