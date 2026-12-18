/// <reference types="vite/client" />

declare module '*.md' {
  const content: string;
  export default content;
}

interface ImportMetaEnv {
  readonly VITE_WALLET_ORIGIN?: string;
  readonly VITE_NETWORK?: string;
  readonly VITE_WALLET_TRANSPORT?: string;
  // Storage slice (src/storage/storageConfig.ts)
  readonly VITE_BLOCKCHAIN_INDEX_URL?: string;
  readonly VITE_DDC_S3_GATEWAY_URL?: string;
  readonly VITE_DDC_CDN_URL?: string;
  readonly VITE_DDC_CLUSTER_ID?: string;
  readonly VITE_STATS_ENDPOINT?: string;
  // Billing slice (src/billing/billingConfig.ts)
  readonly VITE_PAYMENT_URL?: string;
  // Public page and docs (src/cluster/clusterConfig.ts, src/docs/docsConfig.ts)
  readonly VITE_CONSOLE_BACKEND_URL?: string;
  readonly VITE_DOCS_URL?: string;
  readonly VITE_DDC_CLUSTER_NAME?: string;
  readonly VITE_CLUSTER_DOMAIN?: string;
  readonly VITE_TERMS_VERSION?: string;
  // Inference slice (src/inference/inferenceConfig.ts)
  readonly VITE_INFERENCE_GATEWAY_URL?: string;
  readonly VITE_MODELS_CDN_URL?: string;
  // Compute slice: sandboxes and agents (src/compute/computeConfig.ts)
  readonly VITE_COMPUTE_GATEWAY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Set by `/config.js` before the bundle loads (see src/config.ts). */
interface RuntimeConfig {
  walletOrigin?: string;
  network?: string;
  walletTransport?: 'iframe' | 'popup';
  /** Cluster console backend and docs origins for the public page (src/cluster/clusterConfig.ts). */
  consoleBackendUrl?: string;
  docsUrl?: string;
  /** The cluster's name for the header's "Connected to …" chip, e.g. "Dragon 2 (TESTNET)" (src/cluster/clusterConfig.ts). */
  clusterName?: string;
  /**
   * The cluster's domain, e.g. "test.dragon-2.xyz": every service is a subdomain of it (src/cluster/clusterDomain.ts).
   * Optional: without it the console takes its own host minus `developer.`.
   */
  clusterDomain?: string;
  /** Cloudflare Turnstile site key for registration (src/billing/turnstile.ts); empty = off. */
  turnstileSiteKey?: string;
  /** Storage slice (src/storage/storageConfig.ts). */
  storage?: {
    blockchainIndexUrl?: string;
    ddcS3GatewayUrl?: string;
    ddcCdnUrl?: string;
    clusterId?: string;
    statsEndpoint?: string;
  };
  /** Billing slice (src/billing/billingConfig.ts). */
  billing?: {
    paymentUrl?: string;
    termsVersion?: string;
  };
  /** Inference slice (src/inference/inferenceConfig.ts). */
  inference?: {
    gatewayUrl?: string;
    modelsCdnUrl?: string;
  };
  /** Compute slice: sandboxes and agents (src/compute/computeConfig.ts). */
  compute?: {
    gatewayUrl?: string;
  };
}

interface Window {
  __RUNTIME_CONFIG__?: RuntimeConfig;
}
