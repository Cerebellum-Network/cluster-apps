// Placeholder. In a deployment the Helm chart (cef-developer-console) mounts a
// populated config.js over this file; locally, src/config.ts + the storage slice
// (src/storage/storageConfig.ts) fall back to VITE_* env vars. Keys:
//   walletOrigin, network, walletTransport,
//   storage { blockchainIndexUrl, ddcS3GatewayUrl, ddcCdnUrl, clusterId, statsEndpoint },
//   inference { gatewayUrl, modelsCdnUrl },
//     (ddcS3GatewayUrl and inference.gatewayUrl are for the console's own calls; it shows developers
//     s3.<domain> and api.<domain>/inference instead, src/cluster/clusterDomain.ts. The console reads
//     <gatewayUrl>/api/v1/models, /limits and /metrics: the gateway's own host, or https://api.<domain>/inference.)
//   compute { gatewayUrl }  (the compute gateway: sandboxes and agents, src/compute/computeConfig.ts;
//     absent = api.<domain>).
//   turnstileSiteKey  (optional Cloudflare Turnstile on registration, src/billing/turnstile.ts; empty = off).
//   clusterName  (the header's "Connected to <name>" chip and the sign-in page, src/cluster/clusterConfig.ts;
//     e.g. "Dragon 2 (TESTNET)"; empty or absent = no chip; also the `cere login --profile` slug).
//   clusterDomain  (optional; e.g. "test.dragon-2.xyz": the cluster's domain, of which every service is a
//     subdomain: the `cere login --url`, api.<domain> (with the inference API at /inference), s3.<domain>;
//     src/cluster/clusterDomain.ts. Docs links carry it as ?cluster=<domain>.
//     Absent = this console's own host minus `developer.`).
//   consoleBackendUrl, docsUrl  (the public page's cluster stats and docs links, src/cluster/clusterConfig.ts;
//     docsUrl is also Home's docs and coding-agent setup prompt, src/docs/docsConfig.ts; absent = the network's
//     one docs site, docs.compute.dev.ddcdragon.com today).
//   billing { paymentUrl, termsVersion }  (payment-service, src/billing/billingConfig.ts).
window.__RUNTIME_CONFIG__ = window.__RUNTIME_CONFIG__ || {};
