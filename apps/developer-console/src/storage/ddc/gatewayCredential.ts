/**
 * Mint a DDC S3 Gateway credential for the connected wallet.
 *
 * Proxy-backed (set-and-forget, ddc-s3-gateway#44): the wallet has added the
 * gateway as its on-chain proxy (`AccountStore.authorizeGateway`), so the gateway
 * mints DDC tokens off that grant and the console signs no delegation token.
 *   1. Sign the registration body ('data' intent -> bare 64-byte signature, hex,
 *      no 0x, which the gateway's X-Signature verifier expects). The body carries
 *      an empty delegation_token, this browser's device_id and the TTL.
 *   2. `POST /auth/credentials` -> S3 access key / secret.
 */
import { encodeAddress } from '@cere-ddc-sdk/blockchain';
import type { CefSigner } from '@cef-ai/wallet';
import { bytesToHex, hexToBytes, hexWithPrefix } from './hex';
import {
  buildRegistrationBody,
  type GatewayAuthStatus,
  type GatewayClient,
  type GatewayCredentials,
} from './gatewayClient';
import { createDdcSigner } from './signer';

const CREDENTIAL_LABEL = 'developer-console';

/** localStorage key holding this browser's stable device id. */
const DEVICE_ID_KEY = 'dc:deviceId';

/**
 * A stable per-device id so credential registration is idempotent per device:
 * the gateway returns this device's existing credential instead of minting a new
 * row on every reload. Persisted in localStorage; regenerated only if cleared.
 * Private-mode / blocked storage falls back to a fresh ephemeral id (still valid,
 * just not deduplicated across reloads).
 */
export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/**
 * TTL of the proxy-backed S3 credential: 30 days, the product's sign-in cadence.
 * No client-minted delegation token bounds it any more (the gateway mints DDC
 * tokens off the wallet's on-chain proxy grant), so this is just how often the
 * credential is re-registered. Re-registering signs, and a wallet resumed after
 * a reload can only sign behind its passkey prompt, so `bucketStorage` does it
 * silently only for a warm wallet and otherwise from a click (Continue). The
 * credential persists in localStorage and is revoked from Content Storage.
 */
const CREDENTIAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * SDK 3.x decodes an AuthToken subject as SS58 only; the gateway advertises its
 * key as hex, so convert. A value that is already an address passes through.
 * (Ported from ROC's accountPubKeyToSs58.)
 */
export function gatewayPubKeyToSs58(pubKeyOrAddress: string): string {
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(pubKeyOrAddress)) return pubKeyOrAddress;
  const hex = pubKeyOrAddress.startsWith('0x') ? pubKeyOrAddress : `0x${pubKeyOrAddress}`;
  return encodeAddress(hexToBytes(hex));
}

/**
 * `label` names the credential at the gateway: the console's own is
 * `developer-console`; one handed to the `cere` CLI is `cere-cli`.
 */
export async function registerGatewayCredential(
  getSigner: () => CefSigner,
  gateway: GatewayClient,
  label: string = CREDENTIAL_LABEL,
): Promise<GatewayCredentials> {
  // `.describing(...)` labels what the signature authorizes. The 'data' signing
  // intent used below does not raise the wallet's consent screen (only 'extrinsic'
  // does -- see cefDdcSigner), so this is for self-documentation; it is not a popup.
  const signer = createDdcSigner(getSigner).describing('Authorize a DDC storage gateway credential');

  // Proxy-backed registration: the wallet has added the gateway as its on-chain
  // proxy (addProxy, done in AccountStore.authorizeGateway before the first
  // bucket), so the gateway mints DDC tokens off that grant — no client-minted
  // delegation token. We register with an EMPTY delegation_token and a
  // credential TTL; the storage node authorizes the gateway's prev-less token via
  // the owner's honored proxy delegates. The S3 credential is re-minted before it
  // lapses, with no new on-chain grant.
  //
  // device_id makes the console's own credential idempotent per device. The
  // gateway keys that on (wallet, device_id) alone, not the label, so a credential
  // handed to another client (`cere-cli`) goes without it: it must be a row of
  // its own, never the console's (AccountStore.createS3Credential).
  const deviceId = label === CREDENTIAL_LABEL ? getOrCreateDeviceId() : undefined;
  const expiresInSeconds = Math.floor(CREDENTIAL_TTL_MS / 1000);
  // device_id and expires_in_seconds must be inside the SIGNED body, so signer
  // and sender both build it through buildRegistrationBody.
  const body = buildRegistrationBody('', label, deviceId, expiresInSeconds);
  const signature = bytesToHex(await signer.sign(new TextEncoder().encode(body), 'data'));

  return gateway.registerCredentials({
    publicKey: hexWithPrefix(signer.publicKey),
    signature,
    signatureType: signer.type,
    delegationToken: '',
    label,
    deviceId,
    expiresInSeconds,
  });
}

/**
 * Whether the gateway is registered as this wallet's on-chain proxy. Signed GET
 * /auth/status over an EMPTY body ('data' intent: a plain message signature, no
 * consent screen) -- the gateway verifies the signature over the raw (empty) body.
 * Reads `gateway_proxy_registered`, so a returning device can skip a needless
 * add_proxy prompt.
 */
export async function fetchGatewayProxyRegistered(
  getSigner: () => CefSigner,
  gateway: GatewayClient,
): Promise<GatewayAuthStatus> {
  const signer = createDdcSigner(getSigner);
  const signature = bytesToHex(await signer.sign(new Uint8Array(0), 'data'));
  return gateway.getAuthStatus({
    publicKey: hexWithPrefix(signer.publicKey),
    signature,
    signatureType: signer.type,
  });
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Seed the wallet's free CERE for the one-time addProxy, via the gateway's
 * onboarding faucet (TESTNET STOPGAP). A fiat wallet funded by card has its
 * deposit in the customer-deposit contract but 0 free CERE, so it can't pay the
 * addProxy reserve + fee. When `/auth/onboarding/status` reports `fund_wallet`,
 * POST `/auth/onboarding/bootstrap` (same empty-body signature as /auth/status)
 * sends ~10 CERE free, then we wait for it to land on-chain before addProxy.
 *
 * Both the status read and the bootstrap use a 'data'-intent signature (a plain
 * message, no consent popup). On mainnet the gas rides in with the card top-up
 * through the bridge, and this call goes away.
 */
export async function ensureWalletFundedForProxy(getSigner: () => CefSigner, gateway: GatewayClient): Promise<void> {
  const signer = createDdcSigner(getSigner);
  const signature = bytesToHex(await signer.sign(new Uint8Array(0), 'data'));
  const auth = { publicKey: hexWithPrefix(signer.publicKey), signature, signatureType: signer.type };

  const status = await gateway.getOnboardingStatus(auth);
  if (status.nextUserAction !== 'fund_wallet') return; // already funded, or faucet not needed

  await gateway.onboardingBootstrap(auth);
  // Wait for the native transfer to reflect on-chain before addProxy reads the
  // balance. Poll the faucet status (same signature) rather than a blind sleep.
  for (let i = 0; i < 8; i++) {
    await delay(2000);
    const next = await gateway.getOnboardingStatus(auth);
    if (next.nextUserAction !== 'fund_wallet') return;
  }
}

/**
 * Revoke a specific gateway credential (DELETE /auth/credentials), so it stops
 * working at once rather than lapsing in up to 30 days. Signed by the wallet ('data'
 * intent: a plain message signature, no consent screen); the signature covers the
 * exact `{"access_key_id":...}` body bytes, which the gateway binds to the wallet.
 */
export async function revokeGatewayCredential(
  getSigner: () => CefSigner,
  gateway: GatewayClient,
  accessKeyId: string,
): Promise<void> {
  const signer = createDdcSigner(getSigner);
  const body = JSON.stringify({ access_key_id: accessKeyId });
  const signature = bytesToHex(await signer.sign(new TextEncoder().encode(body), 'data'));
  await gateway.deleteCredentials({
    publicKey: hexWithPrefix(signer.publicKey),
    signature,
    signatureType: signer.type,
    body,
  });
}
