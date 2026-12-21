const env = import.meta.env;
const trim = (v: string) => v.replace(/\/$/, '');

/**
 * Deployed builds read their settings at runtime from `/config.js` (the Helm
 * chart mounts it over the image's placeholder), so one image serves every
 * cluster. Local `npm start` falls back to `VITE_*`, then to Dragon 1 devnet.
 */
const runtime: RuntimeConfig = (typeof window !== 'undefined' && window.__RUNTIME_CONFIG__) || {};
const pick = (key: keyof RuntimeConfig, fromEnv: string | undefined, fallback: string) =>
  (runtime[key] as string | undefined) || fromEnv || fallback;
const transport = (v: string): 'iframe' | 'popup' | undefined => (v === 'iframe' || v === 'popup' ? v : undefined);

/**
 * The DDC Payment Service (payments.<host>): the accounts' emails and names,
 * and the plan catalogue. Local `npm start` falls back to devnet; a build
 * without it stays unset (no silent devnet fallback: a testnet console must
 * not show devnet's accounts), and Customers then names buckets by account
 * key only.
 */
const paymentUrl = (runtime.paymentUrl as string | undefined) || env.VITE_PAYMENT_URL;
/** The chain, the same way: a console of another network must never sign on devnet's. */
const chainUrl = (runtime.chainUrl as string | undefined) || env.VITE_CHAIN_URL;

export const config = {
  /** This cluster's console backend (one per cluster). */
  consoleBackendUrl: trim(
    pick('consoleBackendUrl', env.VITE_CONSOLE_BACKEND_URL, 'https://console-backend.compute.dev.ddcdragon.com'),
  ),
  /** SSCP wallet origin. */
  walletOrigin: trim(pick('walletOrigin', env.VITE_WALLET_ORIGIN, 'https://wallet.compute.dev.ddcdragon.com')),
  /**
   * Unset lets the wallet SDK choose: the iframe on https. A framed sign-in is
   * accepted only from origins on wallet-api's WALLET_API_EMBED_TOP_ORIGINS (the
   * dev wallet allows https://localhost:5173); `popup` is the fallback.
   */
  walletTransport: transport(pick('walletTransport', env.VITE_WALLET_TRANSPORT, '')),
  network: pick('network', env.VITE_NETWORK, 'devnet'),
  /**
   * The blockchain the provider's wallet sends its join transactions to: the
   * same chain as the backend's, read and written directly. Local `npm start`
   * falls back to devnet; a build without it connects to no chain and says so.
   */
  chainUrl: chainUrl ? trim(chainUrl) : env.DEV ? 'wss://archive.devnet.cere.network/ws' : undefined,
  paymentUrl: paymentUrl ? trim(paymentUrl) : env.DEV ? 'https://payments.compute.dev.ddcdragon.com' : undefined,
  /**
   * The command a provider runs on the machine to connect it, with `{code}`,
   * `{backend}` and `{cluster}` filled in. The console backend serves the
   * installer (T30 P3, GET /install.sh): it fetches the agent, starts the
   * storage node in Docker and reports the machine with the code.
   */
  installCommand: pick(
    'installCommand',
    env.VITE_INSTALL_COMMAND,
    'curl -fsSL {backend}/install.sh | sudo bash -s -- --code {code}',
  ),
  /** The console's own wallet app id, never the developer console's. */
  appId: 'cluster-console',
  appName: 'Cluster Console',
};
