/**
 * Every source file that makes the wallet sign, and why that never happens on
 * its own. A wallet resumed after a page reload holds no signing keys, so a
 * signature from the background (boot, polling, a page opening) puts up the
 * wallet's passkey prompt: the console must only sign from a click, or when
 * the wallet signs silently. signingPolicy.test.ts fails on a signing file
 * missing here (classify it) and on an entry whose file no longer signs.
 *
 * - `click`: signs only inside a handler the user clicked (Create key, Approve).
 * - `gated`: may run from the background, but signs only while the wallet holds
 *   its keys (`hasKeys`); otherwise it waits for the user's Continue.
 * - `primitive`: the signer, or a helper that signs for a caller listed here;
 *   its callers carry the policy.
 */
export type SigningClass = 'click' | 'gated' | 'primitive';

export const SIGNING_SITES: Record<string, { kind: SigningClass; why: string }> = {
  'applications/AccessTokens/AccessTokens.tsx': {
    kind: 'click',
    why: 'Create key and S3 credential buttons.',
  },
  'applications/Inference/pages/ApiKeys.tsx': { kind: 'click', why: 'Generate key button.' },
  'applications/Inference/pages/Quickstart.tsx': { kind: 'click', why: 'Create key button.' },
  'routes/CliAuthorize/CliAuthorize.tsx': { kind: 'click', why: 'Approve button for the CLI sign-in.' },
  'compute/useComputeToken.ts': {
    kind: 'gated',
    why: 'Mints on mount only while the wallet holds its keys; otherwise needs-signing until Continue (retry).',
  },
  'storage/ddc/bucketStorage.ts': {
    kind: 'gated',
    why: 'Reads register a credential only with the keys held (else SigningNeededError); connect and writes come from clicks.',
  },
  'stores/AccountStore/AccountStore.ts': {
    kind: 'gated',
    why: 'Boot asks /auth/status only with the keys held; extrinsics, keys and credentials are created from clicks.',
  },
  'stores/AccountStore/types.ts': { kind: 'primitive', why: 'The account interface: declarations only.' },
  'storage/ddc/gatewayCredential.ts': {
    kind: 'primitive',
    why: 'Gateway credential and status signatures for bucketStorage.',
  },
  'storage/ddc/cefDdcSigner.ts': { kind: 'primitive', why: 'The DDC signer over the wallet.' },
  'storage/ddc/signer.ts': { kind: 'primitive', why: 'Builds the DDC signer from the session.' },
  'inference/inferenceKey.ts': {
    kind: 'primitive',
    why: 'Signs a COMPUTE key for AccountStore.createInferenceApiKey.',
  },
  'compute/cliGrant.ts': { kind: 'primitive', why: 'Signs a CLI grant for AccountStore.createCliGrant.' },
};

/** What marks a file as signing: a signature, the signer, or a call that mints a signed key or credential. */
export const SIGNING_PATTERN =
  /(?<!Math)\.sign\(|getSigner\(|requireSigner\(|consentSigner\(|registerGatewayCredential\(|fetchGatewayProxyRegistered\(|ensureWalletFundedForProxy\(|revokeGatewayCredential\(|buildInferenceApiKey\(|buildCliGrant\(|createInferenceApiKey\(|createCliGrant\(|createS3Credential\(/;
