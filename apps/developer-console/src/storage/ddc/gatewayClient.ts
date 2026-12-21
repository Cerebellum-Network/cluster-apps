/**
 * Minimal DDC S3 Gateway client for the storage slice.
 *
 * Ported (trimmed) from ROC's `createHttpBucketStorageGatewayClient`
 * (roc/src/features/bucketStorage/browserBucketStorage.ts). Dropped from ROC's
 * version: the per-wallet credential-cap management, targeted revoke, signed
 * list, multi-instance dedupe, and presigned GET. Kept: the S3Client wiring and
 * the two middlewares that make the gateway's CORS accept the request
 * (strip the SDK's flexible-checksum + user-agent headers, set
 * `x-amz-content-sha256`, and drop the trailing bucket slash).
 *
 * NOT runtime-verified yet (needs the live gateway on an https origin the wallet
 * allows -- see STORAGE-SLICE.md). Faithful to ROC's proven shape.
 */
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetBucketAclCommand,
  GetObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutBucketAclCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type PutObjectCommandInput,
} from '@aws-sdk/client-s3';

/** Bodies larger than this are uploaded with S3 multipart; smaller ones in one PUT. */
const MULTIPART_THRESHOLD = 10 * 1024 * 1024;
/**
 * Multipart part size: 8 MiB, not the 5 MiB S3 minimum, on purpose. The DDC
 * gateway assembles a multipart object through a fast path (PutMultipartPiece)
 * only when every non-last part is DDC-aligned — 1024 * 2^n bytes. Other sizes
 * fall back to a streaming assembly that currently fails on CompleteMultipartUpload
 * ("502 ServiceUnavailable: DDC read/write failed during assembly"), which is why
 * 5 MiB parts (5120 * 1024, not a power of two) broke every large upload. 8 MiB
 * (1024 * 2^13) is aligned and >= the 5 MiB minimum, so every non-last part takes
 * the working fast path. Verified on devnet: 5 MiB → Complete 502; 8 MiB → OK.
 * Drop this back to 5 MiB once the gateway's non-aligned assembly path is fixed.
 */
const MULTIPART_PART_SIZE = 8 * 1024 * 1024;
import { storageConfig } from '../storageConfig';
import type { Acl } from './types';

/** One object in a bucket listing: its key and real byte size. */
export interface GatewayObject {
  key: string;
  size: number;
}

/** A bucket as the gateway enumerates it (ListBuckets), with its ACL. */
export interface GatewayBucket {
  name: string;
  isPublic: boolean;
}

export interface GatewayInfo {
  gatewayPublicKey: string;
  clusterId?: string;
  region: string;
}

export interface GatewayCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  /** ms since epoch, from the registration's `expires_at` (absent if the gateway named none). */
  expiresAt?: number;
}

export interface RegisterCredentialsInput {
  publicKey: string;
  signature: string;
  signatureType: string;
  delegationToken: string;
  label?: string;
  /**
   * Stable per-device id. When sent, the gateway makes registration idempotent
   * per device (returns this device's existing credential instead of minting a
   * new row). An older gateway without the field ignores it, so it is always safe
   * to send. The SIGNED body must include it, so signer and sender both pass it
   * through `buildRegistrationBody`.
   */
  deviceId?: string;
  /**
   * Credential TTL in seconds. For a proxy-backed credential (empty
   * delegationToken) there is no 24h delegation token to bound it, so an explicit
   * TTL gives the credential an expiry the client can refresh against. Included in
   * the signed body, so signer and sender both pass it through
   * `buildRegistrationBody`.
   */
  expiresInSeconds?: number;
}

// ── byte / hash helpers (ported from ROC @/utils + browserBucketStorage) ────
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function bodyToArrayBuffer(body: unknown): Promise<ArrayBuffer | undefined> {
  if (typeof body === 'string') return toArrayBuffer(new TextEncoder().encode(body));
  if (body instanceof Uint8Array) return toArrayBuffer(body);
  if (body instanceof ArrayBuffer) return body;
  if (ArrayBuffer.isView(body)) {
    return toArrayBuffer(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
  }
  if (body instanceof Blob) return body.arrayBuffer();
  return undefined;
}

async function sha256HexFromBody(body: unknown): Promise<string | undefined> {
  const buffer = await bodyToArrayBuffer(body);
  if (!buffer) return undefined;
  return toHex(await crypto.subtle.digest('SHA-256', new Uint8Array(buffer)));
}

function findHeaderKey(headers: Record<string, string | undefined>, name: string): string | undefined {
  const n = name.toLowerCase();
  return Object.keys(headers).find((k) => k.toLowerCase() === n);
}
function deleteHeader(headers: Record<string, string | undefined>, name: string): void {
  const k = findHeaderKey(headers, name);
  if (k) delete headers[k];
}
function setHeader(headers: Record<string, string | undefined>, name: string, value: string): void {
  deleteHeader(headers, name);
  headers[name] = value;
}

async function parseJson<T>(res: Response, msg: string): Promise<T> {
  if (!res.ok) throw new Error(`${msg}: ${res.status}`);
  return res.json() as Promise<T>;
}

/**
 * Canonical `POST /auth/credentials` body. The gateway verifies `X-Signature`
 * over the exact raw body bytes, so the signer and the sender MUST build
 * byte-identical JSON -- both go through this helper.
 */
export function buildRegistrationBody(
  delegationToken: string,
  label?: string,
  deviceId?: string,
  expiresInSeconds?: number,
): string {
  return JSON.stringify({
    delegation_token: delegationToken,
    ...(label ? { label } : {}),
    ...(deviceId ? { device_id: deviceId } : {}),
    ...(expiresInSeconds && expiresInSeconds > 0 ? { expires_in_seconds: expiresInSeconds } : {}),
  });
}

// ── S3 client wired for the DDC gateway ─────────────────────────────────────
function createS3Client(baseUrl: string, creds: GatewayCredentials): S3Client {
  const client = new S3Client({
    endpoint: baseUrl,
    forcePathStyle: true,
    maxAttempts: 1,
    region: creds.region,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: creds.accessKeyId, secretAccessKey: creds.secretAccessKey },
  });
  client.middlewareStack.remove('getUserAgentMiddleware');
  client.middlewareStack.remove('addExpectContinueMiddleware');
  // The SDK auto-emits flexible-checksum + user-agent headers the gateway's CORS
  // preflight doesn't whitelist, so the browser blocks the request. Strip them
  // and set x-amz-content-sha256 by hand so SigV4 still has the body integrity.
  client.middlewareStack.addRelativeTo(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- SDK middleware signature
    (next: (arg0: any) => any) => async (args: any) => {
      const request = args.request as { body?: unknown; headers?: Record<string, string | undefined> } | undefined;
      if (request?.headers) {
        for (const h of [
          'amz-sdk-invocation-id',
          'amz-sdk-request',
          'x-amz-user-agent',
          'x-amz-checksum-crc32',
          'x-amz-checksum-crc32c',
          'x-amz-checksum-crc64nvme',
          'x-amz-checksum-sha1',
          'x-amz-checksum-sha256',
          'x-amz-sdk-checksum-algorithm',
        ]) {
          deleteHeader(request.headers, h);
        }
        const payloadHash = await sha256HexFromBody(request.body);
        if (payloadHash) setHeader(request.headers, 'x-amz-content-sha256', payloadHash);
      }
      return next(args);
    },
    {
      name: 'removeDdcCorsUnsupportedSdkHeaders',
      relation: 'before',
      toMiddleware: 'awsAuthMiddleware',
      override: true,
    },
  );
  // A bare-bucket path arrives as `/bucket/`; the gateway wants `/bucket`.
  client.middlewareStack.add(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- SDK middleware signature
    (next: (arg0: any) => any) => async (args: any) => {
      const request = args.request as { path?: string } | undefined;
      if (request?.path && /^\/[^/]+\/$/.test(request.path)) {
        request.path = request.path.replace(/\/$/, '');
      }
      return next(args);
    },
    { name: 'removeTrailingBucketSlashForDdcGateway', step: 'build' },
  );
  return client;
}

/**
 * Tri-state result of the gateway proxy check (`/auth/status`):
 * - `authorized`   — the gateway holds the wallet's on-chain proxy (explicit true).
 * - `unauthorized` — it does not (explicit `gateway_proxy_registered: false`).
 * - `unknown`      — the gateway didn't answer (non-OK response or network error).
 *
 * Only `unauthorized` means "not authorized". `unknown` is a blip, not a revoke,
 * so callers must leave the bucket list and the banner untouched and offer Retry
 * (a gateway hiccup must not look like data loss — #189 review).
 */
export type GatewayAuthStatus = 'authorized' | 'unauthorized' | 'unknown';

export interface GatewayClient {
  getInfo(): Promise<GatewayInfo>;
  registerCredentials(input: RegisterCredentialsInput): Promise<GatewayCredentials>;
  /**
   * Create the bucket at the gateway. The gateway authenticates (SigV4), mints
   * the on-chain bucket on the wallet's behalf (needs the gateway added as a
   * chain proxy) and inserts its own `buckets` row -- the precondition for
   * uploads and signed reads. A chain-only bucket (chainClient.createBucket) is
   * NOT known to the gateway.
   */
  createBucket(creds: GatewayCredentials, bucket: string): Promise<void>;
  putObject(
    creds: GatewayCredentials,
    bucket: string,
    key: string,
    body: Blob | Uint8Array | string,
    contentType: string,
    acl?: Acl,
  ): Promise<void>;
  getObject(creds: GatewayCredentials, bucket: string, key: string): Promise<Blob>;
  setBucketAcl(creds: GatewayCredentials, bucket: string, acl: Acl): Promise<void>;
  getBucketAcl(creds: GatewayCredentials, bucket: string): Promise<Acl>;
  /** Every bucket this wallet owns, as the gateway enumerates them (ListBuckets). */
  listBuckets(creds: GatewayCredentials): Promise<string[]>;
  /** Every object under `prefix`, following ContinuationToken to exhaustion; keys + real sizes. */
  listObjects(creds: GatewayCredentials, bucket: string, prefix?: string): Promise<GatewayObject[]>;
  deleteObject(creds: GatewayCredentials, bucket: string, key: string): Promise<void>;
  /**
   * Whether the gateway is registered as the wallet's on-chain proxy. Signed GET
   * (`/auth/status`) over an EMPTY body; reads `gateway_proxy_registered`.
   */
  getAuthStatus(input: { publicKey: string; signature: string; signatureType: string }): Promise<GatewayAuthStatus>;
  /**
   * Onboarding faucet status (testnet). Signed GET (`/auth/onboarding/status`) over
   * an EMPTY body; returns the gateway's `next_user_action` ("fund_wallet" when the
   * wallet's free balance is below the proxy threshold, null/other when it's fine).
   */
  getOnboardingStatus(input: {
    publicKey: string;
    signature: string;
    signatureType: string;
  }): Promise<{ nextUserAction: string | null }>;
  /**
   * Onboarding faucet (testnet stopgap, #192/#190 flow). Signed POST
   * (`/auth/onboarding/bootstrap`) over an EMPTY body: when the wallet's free
   * balance is < 1 CERE the gateway sends it ~10 CERE so a fiat wallet (deposit in
   * the contract, 0 free CERE) can pay the one-time addProxy. Leaves the DDC
   * deposit untouched. Returns whether native CERE was transferred.
   */
  onboardingBootstrap(input: {
    publicKey: string;
    signature: string;
    signatureType: string;
  }): Promise<{ nativeTransferred: boolean }>;
  /**
   * Revoke this wallet's gateway credentials (so they stop working at once, not in
   * up to 30 days). Signed DELETE (`/auth/credentials`) over `body`
   * (`{"access_key_id":"<key>"}` for a specific credential, or empty for the
   * legacy row). The signature must cover these exact `body` bytes.
   */
  deleteCredentials(input: {
    publicKey: string;
    signature: string;
    signatureType: string;
    body: string;
  }): Promise<void>;
}

export function createGatewayClient(gatewayUrl: string = storageConfig.ddcS3GatewayUrl): GatewayClient {
  const baseUrl = gatewayUrl.replace(/\/+$/, '');

  return {
    async getInfo(): Promise<GatewayInfo> {
      const res = await fetch(`${baseUrl}/auth/info`);
      const data = await parseJson<{ gateway_public_key?: string; cluster_id?: string; region?: string }>(
        res,
        'Failed to load DDC S3 Gateway info',
      );
      if (!data.gateway_public_key || !data.region) throw new Error('DDC S3 Gateway returned malformed auth info.');
      return { gatewayPublicKey: data.gateway_public_key, clusterId: data.cluster_id, region: data.region };
    },

    async registerCredentials(input: RegisterCredentialsInput): Promise<GatewayCredentials> {
      const body = buildRegistrationBody(input.delegationToken, input.label, input.deviceId, input.expiresInSeconds);
      const res = await fetch(`${baseUrl}/auth/credentials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Public-Key': input.publicKey,
          'X-Signature': input.signature,
          'X-Signature-Type': input.signatureType,
        },
        body,
      });
      const data = await parseJson<{
        access_key_id?: string;
        secret_access_key?: string;
        region?: string;
        expires_at?: string | null;
      }>(res, 'Failed to register DDC S3 Gateway credential');
      if (!data.access_key_id || !data.secret_access_key || !data.region) {
        throw new Error('DDC S3 Gateway returned an incomplete credential.');
      }
      return {
        accessKeyId: data.access_key_id,
        secretAccessKey: data.secret_access_key,
        region: data.region,
        expiresAt: data.expires_at ? Date.parse(data.expires_at) : undefined,
      };
    },

    async createBucket(creds, bucket): Promise<void> {
      await createS3Client(baseUrl, creds).send(new CreateBucketCommand({ Bucket: bucket }));
    },

    async putObject(creds, bucket, key, body, contentType, acl): Promise<void> {
      const client = createS3Client(baseUrl, creds);
      const blob: Blob =
        body instanceof Blob
          ? body
          : new Blob([body instanceof Uint8Array ? toArrayBuffer(body) : body], { type: contentType });

      if (blob.size <= MULTIPART_THRESHOLD) {
        const single: PutObjectCommandInput['Body'] = blob;
        await client.send(
          new PutObjectCommand({ Bucket: bucket, Key: key, Body: single, ContentType: contentType, ACL: acl }),
        );
        return;
      }

      // Large file: S3 multipart. Upload DDC-aligned 8 MiB parts (see
      // MULTIPART_PART_SIZE), then complete; abort on any failure so the gateway
      // does not keep orphaned parts.
      const created = await client.send(
        new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType, ACL: acl }),
      );
      const uploadId = created.UploadId;
      if (!uploadId) throw new Error('Gateway did not return an upload id for the multipart upload.');
      try {
        const parts: { ETag: string; PartNumber: number }[] = [];
        let partNumber = 1;
        for (let offset = 0; offset < blob.size; offset += MULTIPART_PART_SIZE) {
          const chunk = blob.slice(offset, Math.min(offset + MULTIPART_PART_SIZE, blob.size));
          const res = await client.send(
            new UploadPartCommand({
              Bucket: bucket,
              Key: key,
              UploadId: uploadId,
              PartNumber: partNumber,
              Body: chunk,
            }),
          );
          if (!res.ETag) throw new Error(`Gateway did not return an ETag for part ${partNumber}.`);
          parts.push({ ETag: res.ETag, PartNumber: partNumber });
          partNumber += 1;
        }
        await client.send(
          new CompleteMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            UploadId: uploadId,
            MultipartUpload: { Parts: parts },
          }),
        );
      } catch (e) {
        await client
          .send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }))
          .catch(() => undefined);
        throw e;
      }
    },

    async getObject(creds, bucket, key): Promise<Blob> {
      const out = await createS3Client(baseUrl, creds).send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!out.Body) throw new Error(`Gateway returned no body for ${bucket}/${key}.`);
      const bytes = await out.Body.transformToByteArray();
      return new Blob([toArrayBuffer(bytes)]);
    },

    async setBucketAcl(creds, bucket, acl): Promise<void> {
      await createS3Client(baseUrl, creds).send(new PutBucketAclCommand({ Bucket: bucket, ACL: acl }));
    },

    async getBucketAcl(creds, bucket): Promise<Acl> {
      // The bucket is public when a grant gives the AllUsers group READ. Anything
      // else -- including no ACL grants -- is private.
      const out = await createS3Client(baseUrl, creds).send(new GetBucketAclCommand({ Bucket: bucket }));
      const publicRead = (out.Grants ?? []).some(
        (g) => (g.Permission === 'READ' || g.Permission === 'FULL_CONTROL') && /AllUsers/i.test(g.Grantee?.URI ?? ''),
      );
      return publicRead ? 'public-read' : 'private';
    },

    async listBuckets(creds): Promise<string[]> {
      const out = await createS3Client(baseUrl, creds).send(new ListBucketsCommand({}));
      return (out.Buckets ?? []).map((b) => b.Name).filter((n): n is string => !!n);
    },

    async listObjects(creds, bucket, prefix): Promise<GatewayObject[]> {
      const client = createS3Client(baseUrl, creds);
      const objects: GatewayObject[] = [];
      let token: string | undefined;
      try {
        do {
          const out = await client.send(
            new ListObjectsV2Command({
              Bucket: bucket,
              Prefix: prefix || undefined,
              MaxKeys: 1000,
              ContinuationToken: token,
            }),
          );
          for (const o of out.Contents ?? []) {
            if (o.Key) objects.push({ key: o.Key, size: o.Size ?? 0 });
          }
          token = out.IsTruncated ? out.NextContinuationToken : undefined;
        } while (token);
        return objects;
      } catch (e) {
        // A bucket the gateway has no row for (e.g. a chain-only bucket created
        // outside the gateway) answers NoSuchBucket -- "no objects", not an error.
        // Any other failure is real and must surface (not be cached as an empty,
        // "fetched" bucket), so re-throw it.
        if ((e as { name?: string })?.name === 'NoSuchBucket') return [];
        throw e;
      }
    },

    async deleteObject(creds, bucket, key): Promise<void> {
      await createS3Client(baseUrl, creds).send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    async getAuthStatus(input): Promise<GatewayAuthStatus> {
      // Signed GET /auth/status over an EMPTY body (the gateway's
      // verifyWalletRequest checks the signature over the raw body, which is empty
      // for GET). Reads `gateway_proxy_registered` -- whether the gateway already
      // holds the wallet's on-chain proxy, so a returning device can skip a
      // needless add_proxy prompt + fee.
      //
      // Tri-state on purpose (#189 review): only an explicit
      // `gateway_proxy_registered: false` means "not authorized". A non-OK
      // response, a network error, or a malformed body is 'unknown' -- a gateway
      // blip must not look like a revoked wallet (which would blank the list and
      // push a needless add_proxy fee). The caller shows Retry on 'unknown'.
      try {
        const res = await fetch(`${baseUrl}/auth/status`, {
          cache: 'no-store',
          headers: {
            'X-Public-Key': input.publicKey,
            'X-Signature': input.signature,
            'X-Signature-Type': input.signatureType,
          },
        });
        if (!res.ok) return 'unknown';
        const data = (await res.json()) as { gateway_proxy_registered?: boolean };
        if (data.gateway_proxy_registered === true) return 'authorized';
        if (data.gateway_proxy_registered === false) return 'unauthorized';
        return 'unknown'; // field missing -> can't tell, treat as a blip
      } catch {
        return 'unknown';
      }
    },

    async getOnboardingStatus(input): Promise<{ nextUserAction: string | null }> {
      // Signed GET /auth/onboarding/status over an EMPTY body (same auth as
      // /auth/status). A non-OK response reads as "no action" so the caller just
      // proceeds to addProxy (which fails loudly if the wallet is truly unfunded).
      try {
        const res = await fetch(`${baseUrl}/auth/onboarding/status`, {
          cache: 'no-store',
          headers: {
            'X-Public-Key': input.publicKey,
            'X-Signature': input.signature,
            'X-Signature-Type': input.signatureType,
          },
        });
        if (!res.ok) return { nextUserAction: null };
        const data = (await res.json()) as { next_user_action?: string | null };
        return { nextUserAction: data.next_user_action ?? null };
      } catch {
        return { nextUserAction: null };
      }
    },

    async onboardingBootstrap(input): Promise<{ nativeTransferred: boolean }> {
      // Signed POST /auth/onboarding/bootstrap over an EMPTY body. Seeds ~10 CERE
      // of free balance when it's below the threshold (the DDC deposit is left
      // alone). Testnet stopgap — on mainnet the gas rides in with the card top-up
      // via the bridge.
      const res = await fetch(`${baseUrl}/auth/onboarding/bootstrap`, {
        method: 'POST',
        headers: {
          'X-Public-Key': input.publicKey,
          'X-Signature': input.signature,
          'X-Signature-Type': input.signatureType,
        },
      });
      const data = await parseJson<{ native_transferred?: boolean }>(res, 'Failed to seed the wallet for setup');
      return { nativeTransferred: data.native_transferred === true };
    },

    async deleteCredentials(input): Promise<void> {
      // Signed DELETE /auth/credentials. The signature covers the exact `body`
      // bytes (`{"access_key_id":"<key>"}` to target a specific credential), which
      // the gateway binds to the wallet signature (internal/mgmt/handler.go
      // RevokeCredential + auth.go verifyWalletRequest). Live-verified: a signed
      // JSON-body DELETE returns 200 {"status":"revoked"}.
      const res = await fetch(`${baseUrl}/auth/credentials`, {
        method: 'DELETE',
        headers: {
          'X-Public-Key': input.publicKey,
          'X-Signature': input.signature,
          'X-Signature-Type': input.signatureType,
          ...(input.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: input.body || undefined,
      });
      // 404 = already gone; treat as success.
      if (!res.ok && res.status !== 404) {
        throw new Error(`Failed to revoke DDC S3 Gateway credentials: ${res.status}`);
      }
    },
  };
}
