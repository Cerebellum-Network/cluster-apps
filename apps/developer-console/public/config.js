// Placeholder. In a deployment the Helm chart (cef-developer-console) mounts a
// populated config.js over this file; locally, src/config.ts + the storage slice
// (src/storage/storageConfig.ts) fall back to VITE_* env vars. Keys:
//   walletOrigin, network, walletTransport,
//   storage { blockchainIndexUrl, ddcS3GatewayUrl, ddcCdnUrl, clusterId, statsEndpoint },
//   inference { gatewayUrl, modelsCdnUrl },
//   compute { gatewayUrl }  (the compute gateway: sandboxes and agents, src/compute/computeConfig.ts).
//   billing { paymentUrl, termsVersion }  (payment-service, src/billing/billingConfig.ts).
//   docs { url }  (the network's developer docs and the coding-agent setup prompt, src/docs/docsConfig.ts).
window.__RUNTIME_CONFIG__ = window.__RUNTIME_CONFIG__ || {};
