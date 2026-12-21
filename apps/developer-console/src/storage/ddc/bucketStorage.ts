/**
 * Object upload/download/ACL/listing through the DDC S3 gateway.
 *
 * The gateway + S3 wiring live in `gatewayClient.ts`; the wallet credential
 * registration in `gatewayCredential.ts`.
 *
 * Credential lifecycle (per the #188 review):
 *   - Registered once per (account, gateway) and persisted in localStorage, so a
 *     reload or a second tab reuses it instead of asking the wallet to sign again.
 *   - Single-flight: concurrent callers share one in-flight registration, so N
 *     buckets do not trigger N parallel registrations.
 *   - Self-healing: an auth failure (403 / InvalidAccessKeyId / expired) drops the
 *     credential, re-registers once, and retries the operation.
 *   - Never registered from the background while the wallet is keyless (after
 *     every page reload): registering signs, and a keyless wallet answers a
 *     signature with its passkey prompt. Reads (bucket list, ACLs, objects) then
 *     fail with SigningNeededError and the page offers Continue (`connect`);
 *     writes come from a click, so they may register.
 */
import type { CefSigner } from '@cef-ai/wallet';
import { storageConfig } from '../storageConfig';
import { createGatewayClient, type GatewayAuthStatus, type GatewayCredentials } from './gatewayClient';
import {
  ensureWalletFundedForProxy,
  fetchGatewayProxyRegistered,
  registerGatewayCredential,
  revokeGatewayCredential,
} from './gatewayCredential';
import { bytesToHex } from './hex';
import type { Acl, BucketStorage, StorageObject, UploadInput } from './types';

/** A credential within this margin of expiry is replaced before use. */
const REFRESH_MARGIN_MS = 60_000;

const GATEWAY = storageConfig.ddcS3GatewayUrl;
/** localStorage key: per (account, gateway), so each wallet keeps its own credential. */
const credKey = (account: string) => `dc:gwCred:${account}:${GATEWAY}`;

function isFresh(c: GatewayCredentials | null): c is GatewayCredentials {
  // `expiresAt` is always set (the gateway's `expires_at` for the TTL the
  // registration asks for), so a missing expiry is treated as stale rather than
  // fresh-forever.
  return !!c && c.expiresAt !== undefined && c.expiresAt - Date.now() > REFRESH_MARGIN_MS;
}

/**
 * Drop every persisted gateway credential, for every account: each is a 30-day
 * S3 key acting for its wallet, so none may outlive the session. Called on
 * sign-out and when the session expires (wallet/session.tsx).
 */
export function clearGatewayCredentials(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k?.startsWith('dc:gwCred:')) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch {
    // storage blocked: nothing was persisted.
  }
}

function readCachedCreds(account: string): GatewayCredentials | null {
  try {
    const raw = localStorage.getItem(credKey(account));
    return raw ? (JSON.parse(raw) as GatewayCredentials) : null;
  } catch {
    return null;
  }
}

function writeCachedCreds(account: string, c: GatewayCredentials): void {
  try {
    localStorage.setItem(credKey(account), JSON.stringify(c));
  } catch {
    // Ignore: private mode / quota. The in-memory copy still serves this session.
  }
}

function clearCachedCreds(account: string): void {
  try {
    localStorage.removeItem(credKey(account));
  } catch {
    // Ignore.
  }
}

/**
 * An S3/gateway error that means the CREDENTIAL itself is stale and must be
 * re-minted. Deliberately narrow: only InvalidAccessKeyId / ExpiredToken /
 * SignatureDoesNotMatch. NOT a plain 403 / AccessDenied -- that is a real
 * permission denial (e.g. a bucket this wallet does not own), and re-registering
 * on it would mint a fresh credential row on every retry (#188 review).
 */
function isAuthError(e: unknown): boolean {
  const name = (e as { name?: string })?.name ?? '';
  const msg = (e as Error)?.message ?? '';
  return /InvalidAccessKeyId|ExpiredToken|SignatureDoesNotMatch/i.test(name + ' ' + msg);
}

/** A read needed a new gateway credential while the wallet can't sign without a prompt. */
export class SigningNeededError extends Error {
  constructor() {
    super('Your wallet needs your passkey to open your storage. Press Continue.');
    this.name = 'SigningNeededError';
  }
}

export const isSigningNeeded = (e: unknown): boolean => (e as Error | null)?.name === 'SigningNeededError';

function contentTypeOf(input: UploadInput): string {
  if (input.contentType) return input.contentType;
  if (input.body instanceof Blob && input.body.type) return input.body.type;
  return 'application/octet-stream';
}

/**
 * `canSign`: whether the wallet signs now without a prompt (it holds its keys).
 * When it doesn't, only a click (`connect`, or a write) may register a credential.
 */
export function createBucketStorage(getSigner: () => CefSigner, canSign: () => boolean): BucketStorage {
  const gateway = createGatewayClient();
  let creds: GatewayCredentials | null = null;
  let pending: Promise<GatewayCredentials> | null = null;

  /** Current wallet account as lowercase hex (no 0x) -- throws if no session. */
  const accountHex = () => bytesToHex(getSigner().publicKey).toLowerCase();

  /** `interactive`: the call comes from a click, so the wallet may prompt. */
  async function ensureCreds(forceNew: boolean, interactive: boolean): Promise<GatewayCredentials> {
    if (!forceNew && isFresh(creds)) return creds;
    const account = accountHex();
    if (!forceNew) {
      const cached = readCachedCreds(account);
      if (isFresh(cached)) {
        creds = cached;
        return cached;
      }
    }
    if (!interactive && !canSign()) throw new SigningNeededError();
    // Single-flight: share one registration across concurrent callers.
    if (!pending) {
      pending = registerGatewayCredential(getSigner, gateway)
        .then((fresh) => {
          creds = fresh;
          writeCachedCreds(account, fresh);
          return fresh;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  }

  /** Run an S3 op; on an auth error, drop the credential, re-register once, retry. */
  async function withCreds<T>(op: (c: GatewayCredentials) => Promise<T>, interactive = false): Promise<T> {
    const c = await ensureCreds(false, interactive);
    try {
      return await op(c);
    } catch (e) {
      if (!isAuthError(e)) throw e;
      creds = null;
      try {
        clearCachedCreds(accountHex());
      } catch {
        // no session to key by -- re-register below will surface the real error.
      }
      const fresh = await ensureCreds(true, interactive);
      return op(fresh);
    }
  }

  return {
    async createBucket(bucketName: string): Promise<void> {
      try {
        await withCreds((c) => gateway.createBucket(c, bucketName), true);
      } catch (e) {
        // Idempotent: a bucket this wallet already owns is not an error.
        const msg = (e as Error)?.message ?? '';
        if (/already (own|exist)/i.test(msg)) return;
        throw e;
      }
    },

    uploadObject(input: UploadInput): Promise<void> {
      return withCreds(
        (c) => gateway.putObject(c, input.bucketName, input.key, input.body, contentTypeOf(input), input.acl),
        true,
      );
    },

    readObject(bucketName, key, interactive = false): Promise<Blob> {
      return withCreds((c) => gateway.getObject(c, bucketName, key), interactive);
    },

    setBucketAcl(bucketName, acl): Promise<void> {
      return withCreds((c) => gateway.setBucketAcl(c, bucketName, acl), true);
    },

    getBucketAcl(bucketName): Promise<Acl> {
      return withCreds((c) => gateway.getBucketAcl(c, bucketName));
    },

    listBuckets(): Promise<string[]> {
      return withCreds((c) => gateway.listBuckets(c));
    },

    async listObjects(bucketName, prefix): Promise<StorageObject[]> {
      return withCreds((c) => gateway.listObjects(c, bucketName, prefix));
    },

    deleteObject(bucketName, key): Promise<void> {
      return withCreds((c) => gateway.deleteObject(c, bucketName, key), true);
    },

    async connect(): Promise<void> {
      await ensureCreds(false, true);
    },

    hasFreshCredential(): boolean {
      try {
        return isFresh(creds) || isFresh(readCachedCreds(accountHex()));
      } catch {
        return false;
      }
    },

    publicUrl(bucketName: string, key: string): string {
      // Public-read objects are served path-style off the gateway origin
      // (anonymous GET `{gateway}/{bucket}/{key}`). The CDN cannot serve gateway
      // objects -- `cdn/<bucket>/<key>` answers 400 "Invalid bucketId" and the
      // gateway writes raw pieces with chain IsPublic=false -- so the gateway
      // origin is the correct public read path (#188 review; reverts the earlier
      // CDN change, which the #185 review had wrongly requested).
      const base = GATEWAY.replace(/\/+$/, '');
      return `${base}/${encodeURIComponent(bucketName)}/${key.split('/').map(encodeURIComponent).join('/')}`;
    },

    isGatewayAuthorized(): Promise<GatewayAuthStatus> {
      return fetchGatewayProxyRegistered(getSigner, gateway);
    },

    ensureWalletFunded(): Promise<void> {
      return ensureWalletFundedForProxy(getSigner, gateway);
    },

    async revokeCredentials(): Promise<void> {
      // Revoke the credential this wallet ALREADY holds (in-memory or persisted) --
      // never register a fresh one just to revoke it, which would add a second
      // back-to-back wallet signature (the flaky-handshake cause of an earlier
      // revoke 401). If there is no credential, there is nothing to revoke.
      const existing = creds ?? readCachedCreds(accountHex());
      if (existing?.accessKeyId) {
        await revokeGatewayCredential(getSigner, gateway, existing.accessKeyId);
      }
      try {
        clearCachedCreds(accountHex());
      } catch {
        // no session: nothing local to clear.
      }
      creds = null;
      pending = null;
    },

    resetCredentials(): void {
      // Keep the per-account localStorage credential (it is reused on the next
      // sign-in of the same wallet); just drop the in-memory copy so the next op
      // re-reads the current account's credential.
      creds = null;
      pending = null;
    },
  };
}
