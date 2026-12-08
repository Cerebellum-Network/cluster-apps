/**
 * Sign once: the wallet signs one delegation message that names a browser-held
 * session key; each service then gets a proof made with that key. The wallet's
 * signature alone is useless to a service that only saw it (it lacks the key's
 * private half, and each challenge nonce is single-use), so the console backend
 * cannot replay it against an operator.
 */
const HEADER = 'cluster-console sign-in\nsession key: ';
const SEPARATOR = '\n---\n';

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/**
 * D = "cluster-console sign-in\nsession key: <K hex>\n---\n" followed by every
 * service's challenge `message`, joined by "\n---\n" (console-backend's first).
 */
export function buildDelegationMessage(sessionKeyHex: string, challengeMessages: readonly string[]): string {
  return `${HEADER}${sessionKeyHex}${SEPARATOR}${challengeMessages.join(SEPARATOR)}`;
}

/** The session key: ECDSA P-256, private half non-extractable. `publicKeyHex` is the raw uncompressed point (65 bytes). */
export interface SessionKey {
  privateKey: CryptoKey;
  publicKeyHex: string;
}

export async function generateSessionKey(subtle: SubtleCrypto = crypto.subtle): Promise<SessionKey> {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const raw = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKeyHex: toHex(raw) };
}

/**
 * The proof for one service: ECDSA-SHA256 by the session key over that
 * service's own challenge message, as IEEE P1363 `r || s` (64 bytes; what
 * WebCrypto produces, not DER), hex.
 */
export async function signProof(
  key: Pick<SessionKey, 'privateKey'>,
  message: string,
  subtle: SubtleCrypto = crypto.subtle,
): Promise<string> {
  const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, new TextEncoder().encode(message));
  return toHex(new Uint8Array(sig));
}
