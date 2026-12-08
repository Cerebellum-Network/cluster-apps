/**
 * Mint a DDC S3 Gateway credential for the connected wallet.
 *
 * Ported from ROC (accountStore.createBucketStorageCredentialRegistration +
 * createGatewayDelegationToken). The flow:
 *   1. Read the gateway's public key (`GET /auth/info`).
 *   2. Mint a wallet-wide, full-access DDC `AuthToken` whose subject is the
 *      gateway (so the gateway may act for the wallet), signed by the wallet.
 *   3. Sign the registration body ('data' intent -> bare 64-byte signature, hex,
 *      no 0x, which the gateway's X-Signature verifier expects).
 *   4. `POST /auth/credentials` -> short-lived S3 access key / secret.
 *
 * NOT runtime-verified yet (needs the live gateway on an https origin the wallet
 * allows -- see STORAGE-SLICE.md).
 */
import { AuthToken } from '@cere-ddc-sdk/ddc';
import { encodeAddress } from '@cere-ddc-sdk/blockchain';
import type { CefSigner } from '@cef-ai/wallet';
import { bytesToHex, hexToBytes, hexWithPrefix } from './hex';
import { buildRegistrationBody, type GatewayClient, type GatewayCredentials } from './gatewayClient';
import { createDdcSigner } from './signer';

const CREDENTIAL_LABEL = 'developer-console';

/**
 * Lifetime of the wallet-wide gateway delegation token: 30 days, the SDK
 * default (`AUTH_TOKEN_EXPIRATION_TIME`). It was 24h (#185 review: a
 * full-access, delegable, wallet-wide bearer), but minting it signs, and a
 * wallet resumed after a reload can only sign behind its passkey prompt: a
 * short lifetime meant a prompt every day. The product choice is a 30-day
 * sign-in. The credential persists in localStorage and is revoked from Content
 * Storage; it is re-registered (from a click when the wallet is keyless) once
 * it lapses.
 */
export const DELEGATION_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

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
  // `.describing(...)` labels what the signature authorizes. The token/data
  // signing intents used below do not raise the wallet's consent screen (only
  // 'extrinsic' does -- see cefDdcSigner), so this is for self-documentation and
  // in case the wallet ever surfaces token-sign consent; it is not a popup.
  const signer = createDdcSigner(getSigner).describing('Authorize a DDC storage gateway credential');
  const info = await gateway.getInfo();

  const token = AuthToken.fullAccess({
    subject: gatewayPubKeyToSs58(info.gatewayPublicKey),
    canDelegate: true,
    expiresIn: DELEGATION_TOKEN_TTL_MS,
  });
  await token.sign(signer);
  const delegationToken = token.toString();

  const body = buildRegistrationBody(delegationToken, label);
  // 'data' intent: a plain message signature (no wallet consent screen, no
  // MultiSignature variant byte) -- the gateway verifies raw bytes.
  const signature = bytesToHex(await signer.sign(new TextEncoder().encode(body), 'data'));

  const tokenExpiresAt = Date.now() + DELEGATION_TOKEN_TTL_MS;
  const creds: GatewayCredentials = await gateway.registerCredentials({
    publicKey: hexWithPrefix(signer.publicKey),
    signature,
    signatureType: signer.type,
    delegationToken,
    label,
  });
  // The S3 credential can outlive -- or carry no expiry at all, in which case it
  // would read as "fresh forever" -- but the delegation token it rides on lapses
  // at DELEGATION_TOKEN_TTL_MS. Cap the effective expiry to the token's lifetime
  // so the credential is re-minted before the token dies (#188 review).
  return {
    ...creds,
    expiresAt: creds.expiresAt === undefined ? tokenExpiresAt : Math.min(creds.expiresAt, tokenExpiresAt),
  };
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
): Promise<boolean> {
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
