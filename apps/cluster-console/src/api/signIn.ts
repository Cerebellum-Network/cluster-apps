import { ApiError, type ConsoleApi } from './client';
import { buildDelegationMessage, generateSessionKey, signProof, toHex } from './delegation';
import type { Operator } from './operators';
import type { SessionInfo } from './types';

/** The part of the wallet's signer sign-in needs (`CefSigner` from @cef-ai/wallet). */
export interface ChallengeSigner {
  readonly type: string;
  sign(
    bytes: Uint8Array,
    intent?: 'data' | 'token' | 'extrinsic',
    opts?: { humanReadable?: string },
  ): Promise<Uint8Array>;
}

/** An operator of the public list, with the client that talks to it. */
export interface OperatorTarget {
  op: Operator;
  api: ConsoleApi;
}

/** What `signOnce` reports about each operator it tried. */
export interface OperatorOutcome {
  op: Operator;
  /** The operator's session, or why it could not be had (it is down, or it refused the wallet). */
  result: { ok: true; info: SessionInfo } | { ok: false; error: unknown };
}

export interface SignOnceResult {
  /** The console backend's session. */
  session: SessionInfo;
  /** One entry per operator in the session's providers; an operator that failed shows "Sign in again". */
  operators: OperatorOutcome[];
}

function checkScheme(signer: ChallengeSigner): 'sr25519' | 'ed25519' {
  const scheme = signer.type;
  if (scheme !== 'sr25519' && scheme !== 'ed25519') {
    throw new Error(
      `The wallet signs with an unsupported key type (${scheme}). Sign in with an ed25519 or sr25519 account.`,
    );
  }
  return scheme;
}

/**
 * Fetches each service's challenge, has the wallet sign the delegation message
 * once, and returns a `verify` for each service that had a challenge. The first
 * service is required (its failure throws); the others are skipped when their
 * challenge cannot be had (the operator is down), which `skipped` reports.
 */
async function delegate(account: string, signer: ChallengeSigner, apis: ConsoleApi[], onSigned?: () => void) {
  const scheme = checkScheme(signer);
  const asked = await Promise.allSettled(apis.map((api) => api.challenge(account)));
  const first = asked[0];
  if (first.status === 'rejected') throw first.reason;
  const used = asked.flatMap((r, i) => (r.status === 'fulfilled' ? [{ i, challenge: r.value }] : []));
  const key = await generateSessionKey();
  const message = buildDelegationMessage(
    key.publicKeyHex,
    used.map((u) => u.challenge.message),
  );
  const wallet = await signer.sign(new TextEncoder().encode(message), 'data', { humanReadable: message });
  onSigned?.();
  const signature = toHex(wallet);
  const verify = new Map<number, () => Promise<SessionInfo>>(
    used.map(({ i, challenge }) => [
      i,
      async () =>
        apis[i].verify({
          challenge_id: challenge.challenge_id,
          account,
          signature,
          scheme,
          signed_message: message,
          session_key: key.publicKeyHex,
          session_key_signature: await signProof(key, challenge.message),
        }),
    ]),
  );
  return { verify, skipped: asked.map((r, i) => (r.status === 'rejected' ? { i, error: r.reason as unknown } : null)) };
}

/**
 * Sign once (contract "Sign once"): ONE wallet signature covers the console
 * backend and every operator the cluster admitted. The console backend is
 * verified first; then each operator its session lists under `providers`,
 * each with its own session-key proof. An operator that is down or refuses
 * does not fail the sign-in: it is reported for "Sign in again".
 *
 * `onSigned` fires once the wallet has signed, while the services check it.
 */
export async function signOnce(
  consoleApi: ConsoleApi,
  account: string,
  signer: ChallengeSigner,
  operators: OperatorTarget[],
  onSigned?: () => void,
): Promise<SignOnceResult> {
  const d = await delegate(account, signer, [consoleApi, ...operators.map((o) => o.api)], onSigned);
  const session = await d.verify.get(0)!();
  const wanted = new Set((session.providers ?? []).flatMap((p) => p.operators.map((o) => o.id)));
  const outcomes = await Promise.all(
    operators.map(async (t, n): Promise<OperatorOutcome | null> => {
      if (!wanted.has(t.op.id)) return null;
      const skipped = d.skipped[n + 1];
      if (skipped) return { op: t.op, result: { ok: false, error: skipped.error } };
      try {
        return { op: t.op, result: { ok: true, info: await d.verify.get(n + 1)!() } };
      } catch (error) {
        return { op: t.op, result: { ok: false, error } };
      }
    }),
  );
  return { session, operators: outcomes.filter((o): o is OperatorOutcome => o !== null) };
}

/** "Sign in again" on one operator: the same flow for that operator alone, one wallet signature. */
export async function signOperator(
  api: ConsoleApi,
  account: string,
  signer: ChallengeSigner,
  onSigned?: () => void,
): Promise<SessionInfo> {
  const d = await delegate(account, signer, [api], onSigned);
  return d.verify.get(0)!();
}

/** The backend refused the wallet because it has no role in this cluster. */
export const isNoRole = (e: unknown): boolean => e instanceof ApiError && e.code === 'no_role';

/** Wallet error codes that mean "the wallet needs one more click from the page" to sign. */
const NEEDS_CLICK = new Set(['gesture-required', 'popup-blocked']);

export function needsClick(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' && NEEDS_CLICK.has(code);
}

/** A wallet error in the console's words; null when it is not the wallet's. */
export function walletMessage(e: unknown): string | null {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return null;
  switch (code) {
    case 'user-cancelled':
    case 'popup-closed':
      return 'Sign-in was cancelled in the wallet.';
    case 'popup-blocked':
      return 'The browser blocked the wallet window. Allow pop-ups for this site and try again.';
    case 'unauthorized':
      return 'The wallet session ended. Sign in again.';
    default:
      return null;
  }
}

/** The wallet's public key as the backend knows the account: lowercase hex, no 0x. */
export const normalizeKey = (pk: string) => pk.trim().toLowerCase().replace(/^0x/, '');

/** The person closed or cancelled the wallet window: back to idle, nothing to report. */
export function isCancelled(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'popup-closed' || code === 'user-cancelled';
}

/**
 * What the sign-in page shows after a failed attempt with `publicKeyHex`'s
 * wallet: the banner text (null for a cancelled wallet window) and, for a
 * wallet with no role, the full key to send to the cluster manager.
 */
export function failureOf(
  e: unknown,
  publicKeyHex: string | null,
  describe: (e: unknown) => string,
): { error: string | null; deniedKey: string | null } {
  if (isCancelled(e)) return { error: null, deniedKey: null };
  return {
    error: walletMessage(e) ?? describe(e),
    deniedKey: publicKeyHex && isNoRole(e) ? normalizeKey(publicKeyHex) : null,
  };
}
