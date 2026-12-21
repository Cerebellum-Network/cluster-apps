import { makeAutoObservable, runInAction } from 'mobx';
import Reporting from '@cluster-apps/reporting';

import { CERE_DECIMALS } from '~/constants';
import { createChainClient } from '~/storage/ddc/chainClient';
import { createBucketStorage, isSigningNeeded } from '~/storage/ddc/bucketStorage';
import { createDdcSigner } from '~/storage/ddc/signer';
import { createGatewayClient } from '~/storage/ddc/gatewayClient';
import { gatewayPubKeyToSs58, registerGatewayCredential } from '~/storage/ddc/gatewayCredential';
import type { GatewayCredentials } from '~/storage/ddc/gatewayClient';
import { generateBucketName } from '~/storage/gatewayBuckets';
import { buildInferenceApiKey } from '~/inference/inferenceKey';
import { buildCliGrant } from '~/compute/cliGrant';
import type { CefSigner } from '@cef-ai/wallet';
import type { BucketStorage, GatewayAuthStatus } from '~/storage/ddc/types';
import type { Account, AccountStatus, Bucket, ReadyAccount, SessionInput } from './types';
import { knownGatewayAuthorized, rememberGatewayAuthorized } from './gatewayAuthorized';
import { readCachedBuckets, writeCachedBuckets } from './bucketsCache';

const toCere = (units: bigint | null | undefined) =>
  units == null ? undefined : parseFloat((Number(units) / 10 ** CERE_DECIMALS).toFixed(2));

/**
 * The account store, on the current stack. The CEF wallet is bridged in via
 * `setSession` (App.tsx). Storage goes through the DDC S3 gateway: buckets are
 * created through the gateway (addressed by name, after a one-time Proxy
 * authorization). The bucket list and each bucket's public/private flag are read
 * from the gateway itself (ListBuckets / GetBucketAcl), and the proxy state from
 * `/auth/status` (remembered per account once seen, since asking needs a warm
 * wallet: see gatewayAuthorized.ts). Deposit is read from chain.
 */
export class AccountStore implements Account {
  private chain = createChainClient();
  private gateway = createGatewayClient();
  readonly storage: BucketStorage = createBucketStorage(
    () => this.requireSigner(),
    () => !!this.session?.hasKeys,
  );

  private session: SessionInput | null = null;
  private _buckets?: Bucket[];
  private _bucketsLoading = false;
  private _bucketsError: string | null = null;
  private _deposit?: bigint;
  private _balance?: bigint;
  /**
   * The gateway's answer to /auth/status, tri-state (#189 review). Undefined
   * until it is asked: a cold wallet is not asked (see bootstrap), and a probe
   * in flight is not a failure. 'unknown' is a probe that got no answer.
   */
  private _gatewayAuthStatus?: GatewayAuthStatus;
  private _storageNeedsSigning = false;

  constructor() {
    makeAutoObservable<AccountStore, 'chain' | 'gateway'>(this, { storage: false, chain: false, gateway: false });
  }

  /** Bridge: the React wallet SessionProvider pushes session changes here. */
  setSession(next: SessionInput | null) {
    const prev = this.session;
    this.session = next;
    const prevAcc = prev?.account ?? null;
    const nextAcc = next?.account ?? null;
    const connected = next?.state === 'connected' && !!nextAcc;
    // Only a genuine switch to a DIFFERENT wallet must drop the in-memory
    // credential -- NOT the initial connect (null -> x) or a transient resume
    // (x -> null), which previously wiped it and forced a fresh signature on every
    // reload (#188 review). The persisted per-account credential is kept either way.
    if (prevAcc && nextAcc && prevAcc !== nextAcc) this.storage.resetCredentials();
    if (connected && prevAcc !== nextAcc) {
      void this.bootstrap();
    } else if (connected && next?.hasKeys && !prev?.hasKeys) {
      // The wallet turned warm (the user signed something): what waited for it runs now, at no prompt.
      // The probe goes first: a re-read keys off it (a wallet with no proxy can't register a credential).
      void (async () => {
        if (this._gatewayAuthStatus !== 'authorized') await this.loadGatewayStatus();
        if (this._storageNeedsSigning) await this.refreshBuckets();
      })();
    } else if (!connected) {
      this.cleanup();
    }
  }

  private requireSigner(): CefSigner {
    if (!this.session) throw new Error('Account is not ready');
    return this.session.getSigner();
  }

  private requireAccount(): string {
    const acc = this.session?.account;
    if (!acc) throw new Error('Account is not ready');
    return acc;
  }

  /** The connected wallet as a DDC signer carrying a consent description. */
  private consentSigner(consent: string) {
    return createDdcSigner(() => this.requireSigner()).describing(consent);
  }

  /** Kept for AppStore.init(): the wallet connects through the React SessionProvider. */
  async init(): Promise<void> {}

  private async bootstrap() {
    const acc = this.session?.account;
    if (acc && !this.session?.walletless) {
      if (knownGatewayAuthorized(acc)) {
        runInAction(() => (this._gatewayAuthStatus = 'authorized'));
      } else if (this.session?.hasKeys) {
        // Awaited before the loads below because refreshBuckets() keys off it: a
        // wallet with no proxy must skip ListBuckets (a proxy-backed credential
        // can't be registered for it) and show the empty state.
        await this.loadGatewayStatus();
        // Signed out or switched while it asked: the new session runs its own bootstrap.
        if (this.session?.account !== acc) return;
      }
      // A cold wallet (every page reload) is not asked: /auth/status is signed,
      // and that signature would put up the passkey prompt on every refresh.
      // Storage's Continue and Authorize ask it first, inside the click.
    }
    await Promise.all([this.refreshBuckets(), this.refreshDeposit(), this.refreshBalance()]);
  }

  /**
   * Read the proxy state from the gateway (a signed request: only with a warm
   * wallet or in a click). Tri-state: a failed probe is 'unknown', not
   * 'unauthorized', so a gateway blip doesn't blank an authorized wallet's bucket
   * list or push a needless add_proxy fee (#189 review). Shared by bootstrap, the
   * wallet turning warm, Continue and the "Retry" action.
   */
  private async loadGatewayStatus() {
    const acc = this.session?.account;
    if (!acc) return;
    let status: GatewayAuthStatus;
    try {
      status = await this.storage.isGatewayAuthorized();
    } catch (e) {
      Reporting.error(e);
      status = 'unknown';
    }
    // The wallet may have signed out or switched while this was asking.
    if (this.session?.account !== acc) return;
    if (status !== 'unknown') rememberGatewayAuthorized(acc, status === 'authorized');
    runInAction(() => (this._gatewayAuthStatus = status));
  }

  private cleanup() {
    runInAction(() => {
      this._buckets = undefined;
      this._bucketsLoading = false;
      this._bucketsError = null;
      this._deposit = undefined;
      this._balance = undefined;
      this._gatewayAuthStatus = undefined;
      this._storageNeedsSigning = false;
    });
    this.storage.resetCredentials();
  }

  get status(): AccountStatus {
    return this.session?.state ?? 'idle';
  }
  get account() {
    return this.session?.account ?? undefined;
  }
  get address() {
    return this.session?.address ?? undefined;
  }
  get email() {
    return this.session?.email ?? undefined;
  }
  isReady(): this is ReadyAccount {
    return this.status === 'connected' && !!this.account;
  }

  get deposit() {
    return toCere(this._deposit);
  }
  get balance() {
    return toCere(this._balance);
  }
  get buckets() {
    return this._buckets;
  }
  get bucketsLoading() {
    return this._bucketsLoading;
  }
  /**
   * Why the last bucket listing failed, or null. While set, `buckets` is the
   * list from before the failure (or [] when there was none), so an empty list
   * does not mean "no buckets".
   */
  get bucketsError() {
    return this._bucketsError;
  }
  /**
   * Storage reads need a new gateway credential, and minting it would put up the
   * wallet's passkey prompt (a keyless wallet, after a reload): the page offers
   * Continue (`connectStorage`) instead of signing on its own. `buckets` is then
   * the list as last read on this device.
   */
  get storageNeedsSigning() {
    return this._storageNeedsSigning;
  }

  /** From a click: get the gateway credential (the wallet may ask for the passkey), then read the buckets again. */
  async connectStorage() {
    // Ask the proxy state first, inside the click: a wallet with no proxy can't
    // register a proxy-backed credential, so it gets the empty state and
    // "Allow Cere to manage your storage" instead of a failed Continue.
    if (this._gatewayAuthStatus !== 'authorized') await this.loadGatewayStatus();
    if (this._gatewayAuthStatus !== 'unauthorized') await this.storage.connect();
    runInAction(() => (this._storageNeedsSigning = false));
    await this.refreshBuckets();
  }

  /** Whether this wallet has authorized the storage gateway (observable). */
  get gatewayAuthorized() {
    return this._gatewayAuthStatus === 'authorized';
  }
  /**
   * Tri-state gateway proxy status (observable). 'unknown' = the gateway didn't
   * answer; the UI shows a Retry rather than treating it as "not authorized".
   * Undefined = not asked yet (a cold wallet, or the probe is in flight).
   */
  get gatewayAuthStatus() {
    return this._gatewayAuthStatus;
  }

  /** Load the account's buckets from the gateway (ListBuckets + GetBucketAcl). */
  async refreshBuckets() {
    if (!this.session?.account) {
      runInAction(() => {
        this._buckets = undefined;
        this._bucketsError = null;
      });
      return;
    }
    if (this.session.walletless) {
      // Listing signs a gateway request; this view has no wallet to sign with.
      runInAction(() => {
        this._buckets = [];
        this._bucketsError = 'no wallet in this development view';
      });
      return;
    }
    // A wallet that hasn't authorized the gateway has no proxy, so ListBuckets ->
    // ensureCreds would register a proxy-backed credential and 400. Skip the call
    // and show the empty state (Create bucket authorizes on first use; a revoked
    // wallet re-authorizes via "Allow Cere to manage your storage").
    if (this._gatewayAuthStatus === 'unauthorized') {
      runInAction(() => {
        this._buckets = [];
        this._bucketsError = null;
        this._bucketsLoading = false;
        this._storageNeedsSigning = false;
      });
      return;
    }
    // Couldn't determine the proxy state (a gateway blip). Don't call ListBuckets
    // and -- crucially -- don't blank a populated list or flip the "not authorized"
    // banner on; the page shows "Couldn't load your buckets. Retry" instead, so a
    // hiccup never looks like data loss or pushes a needless add_proxy (#189 review).
    // The error is set so other pages don't read the list as "no buckets".
    if (this._gatewayAuthStatus === 'unknown') {
      runInAction(() => {
        this._buckets = this._buckets ?? [];
        this._bucketsError = 'the storage gateway did not respond';
        this._bucketsLoading = false;
      });
      return;
    }
    const acc = this.session.account;
    // A sign-out or account switch while a read is in flight: its answer is for the old account.
    const stale = () => this.session?.account !== acc;
    runInAction(() => {
      this._bucketsLoading = true;
    });
    try {
      const names = await this.storage.listBuckets();
      const buckets = await Promise.all(
        names.map(async (name) => {
          let isPublic = false;
          try {
            isPublic = (await this.storage.getBucketAcl(name)) === 'public-read';
          } catch (e) {
            // A lapsed credential is not "private": the whole read waits for Continue (below).
            if (isSigningNeeded(e)) throw e;
            Reporting.error(e); // another ACL read failure defaults to private, not a broken list
          }
          return { name, isPublic } satisfies Bucket;
        }),
      );
      if (stale()) return;
      writeCachedBuckets(acc, buckets);
      runInAction(() => {
        this._buckets = buckets;
        this._bucketsError = null;
        this._storageNeedsSigning = false;
      });
    } catch (e) {
      if (stale()) return;
      if (isSigningNeeded(e)) {
        // The credential lapsed and the wallet can't sign without a prompt: show
        // the list as last read here, and let the page offer Continue.
        const cached = readCachedBuckets(acc);
        runInAction(() => {
          this._storageNeedsSigning = true;
          this._buckets = this._buckets ?? cached ?? [];
          this._bucketsError = cached ? null : (e as Error).message;
        });
        return;
      }
      Reporting.error(e);
      // Keep whatever we had rather than flipping a populated list to empty,
      // and say that the listing failed so pages don't read [] as "no buckets".
      runInAction(() => {
        this._buckets = this._buckets ?? [];
        this._bucketsError = e instanceof Error ? e.message : String(e);
      });
    } finally {
      if (!stale()) {
        runInAction(() => {
          this._bucketsLoading = false;
        });
      }
    }
  }

  private async refreshDeposit() {
    const addr = this.session?.address;
    if (!addr) return;
    try {
      const d = await this.chain.getDeposit(addr);
      if (this.session?.address !== addr) return; // signed out or switched meanwhile
      runInAction(() => {
        this._deposit = d;
      });
    } catch (e) {
      Reporting.error(e);
    }
  }

  private async refreshBalance() {
    const addr = this.session?.address;
    if (!addr) return;
    try {
      const b = await this.chain.getBalance(addr);
      if (this.session?.address !== addr) return; // signed out or switched meanwhile
      runInAction(() => {
        this._balance = b;
      });
    } catch (e) {
      Reporting.error(e);
    }
  }

  /** Authorize the DDC storage gateway to act for this wallet (addProxy, once). */
  async authorizeGateway() {
    const acc = this.requireAccount();
    // Ask the gateway whether the proxy already exists (new device, or a prior
    // grant) before prompting -- avoids a needless add_proxy popup and fee. Only a
    // definite 'authorized' skips addProxy; on 'unauthorized' or 'unknown' we go
    // ahead (addProxy is idempotent -- Proxy.Duplicate is swallowed below).
    if ((await this.storage.isGatewayAuthorized()) === 'authorized') {
      rememberGatewayAuthorized(acc, true);
      runInAction(() => {
        this._gatewayAuthStatus = 'authorized';
      });
      return;
    }
    // A fiat wallet (deposit in the contract, 0 free CERE) can't pay the addProxy
    // reserve + fee. Seed free CERE via the gateway's onboarding faucet first
    // (no-op once funded). TESTNET STOPGAP — on mainnet the gas rides in with the
    // card top-up through the bridge, and this call drops out.
    await this.storage.ensureWalletFunded();
    const info = await this.gateway.getInfo();
    const ss58 = gatewayPubKeyToSs58(info.gatewayPublicKey);
    try {
      await this.chain.addProxy(
        ss58,
        this.consentSigner(
          'Allow Cere to manage your storage for you. You can turn this off anytime on the Content Storage page.',
        ),
      );
    } catch (e) {
      // `Proxy.Duplicate` means the gateway is already a proxy for this wallet,
      // i.e. already authorized — not an error. Anything else is real.
      if (!/duplicate/i.test((e as Error)?.message ?? '')) throw e;
    }
    rememberGatewayAuthorized(acc, true);
    runInAction(() => {
      this._gatewayAuthStatus = 'authorized';
    });
  }

  /**
   * Revoke the storage gateway's authorization: remove its on-chain proxy AND
   * delete the gateway credential (removeProxy alone leaves the credential working
   * -- data ops for up to 30 days, index ops indefinitely). After this the gateway can
   * no longer act for the wallet; the next create re-authorizes.
   */
  async revokeGateway() {
    const info = await this.gateway.getInfo();
    const ss58 = gatewayPubKeyToSs58(info.gatewayPublicKey);
    try {
      await this.chain.removeProxy(ss58, this.consentSigner('Stop Cere from managing your storage'));
    } catch (e) {
      // `NotFound` means there is no such proxy -- already revoked. Treat as done;
      // anything else is real.
      if (!/not ?found/i.test((e as Error)?.message ?? '')) throw e;
    }
    try {
      await this.storage.revokeCredentials();
    } catch (e) {
      Reporting.error(e); // best-effort: the proxy is already gone, which is the main effect
    }
    if (this.session?.account) rememberGatewayAuthorized(this.session.account, false);
    runInAction(() => {
      this._gatewayAuthStatus = 'unauthorized';
    });
  }

  /**
   * Re-probe the gateway proxy state and reload buckets. Backs the "Retry" action
   * the storage page shows when the status is 'unknown' (a gateway blip).
   */
  async retryGateway() {
    if (!this.session?.account) return;
    await this.loadGatewayStatus();
    await this.refreshBuckets();
  }

  /** Create a gateway bucket (authorizing the gateway first if needed). Returns its name. */
  async createBucket(): Promise<string> {
    this.requireAccount();
    await this.authorizeGateway();
    const name = generateBucketName();
    await this.storage.createBucket(name);
    await this.refreshBuckets();
    return name;
  }

  async saveBucket(name: string, params: { isPublic: boolean }) {
    await this.storage.setBucketAcl(name, params.isPublic ? 'public-read' : 'private');
    await this.refreshBuckets();
  }

  /**
   * Mint a COMPUTE-only Inference API key (a base58 DDC bearer token) scoped to
   * `bucketId`, signed by this wallet (which must own the bucket). Shown once;
   * stateless, so it only expires. Signs, so call from a user gesture.
   */
  async createInferenceApiKey(bucketId: bigint, ttlMs: number): Promise<string> {
    this.requireAccount();
    const signer = createDdcSigner(() => this.requireSigner());
    return buildInferenceApiKey(signer, { bucketId, expiresInMs: ttlMs });
  }

  /**
   * Sign the `cere` CLI's grant (browser sign-in): a COMPUTE token for `bucketId` whose subject is the CLI's own
   * ed25519 key, so the CLI must sign a token under it to use it. Signs, so call from a user gesture.
   */
  async createCliGrant(bucketId: bigint, cliKey: string, ttlMs: number): Promise<string> {
    this.requireAccount();
    const signer = createDdcSigner(() => this.requireSigner());
    return buildCliGrant(signer, { bucketId, cliKey, expiresInMs: ttlMs });
  }

  /**
   * A separate S3 gateway credential for another client (the `cere` CLI): its
   * own label at the gateway, not the console's cached one, so handing it out
   * never shares the console's credential. Signs, so call from a user gesture.
   * Proxy-backed like the console's own, so the gateway must hold the wallet's
   * proxy first: authorize it if this wallet hasn't (one addProxy, as for a bucket).
   */
  async createS3Credential(label: string): Promise<GatewayCredentials> {
    this.requireAccount();
    if (this._gatewayAuthStatus !== 'authorized') await this.authorizeGateway();
    return registerGatewayCredential(() => this.requireSigner(), this.gateway, label);
  }

  async topUp(amount: number) {
    const addr = this.session?.address;
    if (!addr) throw new Error('Account is not ready');
    const value = BigInt(Math.round(amount * 10 ** CERE_DECIMALS));
    // Name the amount in the wallet consent so the user approves a known figure,
    // not an opaque "add a deposit" (#185 review). `addr` is the depositor: the
    // deposit is credited to it and funded from it.
    await this.chain.deposit(value, this.consentSigner(`Add a ${amount} CERE deposit to DDC`), addr);
    await Promise.all([this.refreshDeposit(), this.refreshBalance()]);
  }
}
