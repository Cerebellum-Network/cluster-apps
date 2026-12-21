# Developer Console

- [Project structure](./STRUCTURE.md)

## Run it locally, against devnet

From the repository root (Node 22.13.0, `.nvmrc`):

1. Install dependencies:

   ```
   npm i
   ```

2. Copy the devnet environment file (Dragon 1 devnet: the blockchain index, the DDC S3 gateway, the inference,
   compute and payment services, and the devnet wallet):

   ```
   cp .env.dev .env
   ```

3. Start the console:

   ```
   npm run start -w apps/developer-console
   ```

4. Open http://localhost:5173/ (Vite takes the next free port, such as 5174, when 5173 is busy; it prints the URL).

`.env.dev` holds the same values as the deployed devnet console's `/config.js`:

| Variable | Devnet value |
| --- | --- |
| `VITE_NETWORK` | `devnet` |
| `VITE_WALLET_ORIGIN` | `https://wallet.compute.dev.ddcdragon.com` |
| `VITE_BLOCKCHAIN_INDEX_URL` | `https://storage.devnet.dragon-1.xyz` |
| `VITE_DDC_S3_GATEWAY_URL` | `https://ddc-s3-gateway.compute.dev.ddcdragon.com` |
| `VITE_DDC_CDN_URL` | `https://cdn.devnet.dragon-1.xyz` |
| `VITE_DDC_CLUSTER_ID` | `0x7f82864e4f097e63d04cc279e4d8d2eb45a42ffa` |
| `VITE_INFERENCE_GATEWAY_URL` | `https://inference-gateway.compute.dev.ddcdragon.com` |
| `VITE_MODELS_CDN_URL` | `https://cdn.dragon-1.xyz` |
| `VITE_PAYMENT_URL` | `https://payments.compute.dev.ddcdragon.com` |
| `VITE_CONSOLE_BACKEND_URL` | `https://console-backend.compute.dev.ddcdragon.com` |
| `VITE_DOCS_URL` | `https://docs.compute.dev.ddcdragon.com` |
| `VITE_COMPUTE_GATEWAY_URL` | `https://api.compute.dev.ddcdragon.com` |

The inference and S3 gateway URLs are where the console makes its own calls (the model catalogue, usage and limits;
uploads and downloads). The console never shows them: developers are shown the cluster's `api.` and `s3.` hosts (below).
`VITE_DOCS_URL` is the network's one docs site, which is also the default (below).

`.env.dev` also sets `VITE_DDC_CLUSTER_NAME` (`Dragon 1`), the name in the header's green "Connected to …" chip and on
the sign-in page. A deployment sets `clusterName` in `/config.js` instead (dragon-ansible's
`developer_console_cluster_name`): `Dragon 1` on mainnet, `Dragon 1 (TESTNET)`, `Dragon 1 (DEVNET)`, `Dragon 2 (TESTNET)`.
Without either the console names no cluster: no chip, and the title is "Developer Console".

### The cluster's domain

Every command, snippet and docs link the console shows is for the cluster it runs on. Each cluster has one domain, and
each service developers call is a fixed subdomain of it, as the developer docs give them:

| Host | What |
| --- | --- |
| `api.<domain>` | The API: sandboxes and agents under `/v1`, the inference API under `/inference` |
| `s3.<domain>` | The S3 API of the cluster's storage, path-style |
| `developer.<domain>` | This console |

The inference API, `https://api.<domain>/inference`, has the inference gateway's own paths under it:

| URL | What |
| --- | --- |
| `https://api.<domain>/inference/openai/v1` | The OpenAI-compatible base URL (OpenAI SDKs, editors) |
| `https://api.<domain>/inference/anthropic` | The Anthropic-compatible base URL (Anthropic SDKs, Claude Code, agents); the SDK adds `/v1/messages` |
| `https://api.<domain>/inference/openai/v1/audio/transcriptions` | Speech to text, the OpenAI audio API |
| `https://api.<domain>/inference/api/v1/…` | The gateway's native API: `inference`, `models`, `limits`, `metrics` |

The developer docs are one site for the whole network, not one per cluster: `https://docs.compute.dev.ddcdragon.com`
today (`NETWORK_DOCS_URL`, `src/docs/docsConfig.ts`).

| Cluster | Domain |
| --- | --- |
| devnet | `compute.dev.ddcdragon.com` |
| Dragon 1 testnet | `compute.test.ddcdragon.com` |
| Dragon 2 testnet | `test.dragon-2.xyz` |

The console takes the domain from `clusterDomain` in `/config.js` (`VITE_CLUSTER_DOMAIN` locally; `.env.dev` sets
devnet's), else from its own host minus `developer.`, else from a configured service URL, which may still name an
older host (`src/cluster/clusterDomain.ts`). From it:

- the CLI sign-in, `cere login --url <domain> --profile <slug of clusterName> --default` (cere 0.2.0), with the 0.1.x
  line, `cere login --api-url https://api.<domain> --console-url https://developer.<domain>`, under it (0.1.x finds
  the console from the API's URL only for its old name; a `--token-stdin` sign-in gives `--api-url` alone;
  `src/compute/cliLogin.ts`);
- the docs links, each with `?cluster=<domain>`, so the network's docs open on this cluster (`docsUrl`, when set,
  takes the place of the network's site; `src/docs/docsConfig.ts`), and the coding-agent setup prompt, which points at
  the cluster's own setup file on the docs, `<docs>/md/<domain>/agent-setup.md`;
- the compute gateway and `CERE_API_URL`, `https://api.<domain>`, unless `compute.gatewayUrl` is set for the
  console's own calls (`src/compute/computeConfig.ts`);
- the inference API in every snippet, base URL and agent definition: `https://api.<domain>/inference/openai/v1`, the
  OpenAI SDK's base URL, and `https://api.<domain>/inference/anthropic`, the Anthropic SDK's and the agents' model
  (`src/inference/gateway.ts`). The example agents' model key is bound to `api.<domain>` (`cere secret set
  ddc-inference --from-login --host api.<domain>`), and a run may POST under `/inference/`;
- the S3 endpoint, `https://s3.<domain>` (`src/storage/s3Endpoint.ts`).

The console's own calls use the configured URLs as they are: `inference.gatewayUrl` for `<gatewayUrl>/api/v1/models`,
`/api/v1/limits` and `/api/v1/metrics`, so it is the inference gateway's own host or, with no other change,
`https://api.<domain>/inference`; and `storage.ddcS3GatewayUrl` for uploads, downloads and the S3 credential's
`AWS_REGION` (the region the gateway gave the credential).

A deployed console reads these from `/config.js` (the `cef-developer-console` Helm chart) instead; `src/config.ts`
and the slices under `src/storage`, `src/inference`, `src/billing` and `src/compute` say which key is which.
Sandboxes and Agents call the compute gateway of the console's own cluster. A console that knows no cluster domain and
has no `compute.gatewayUrl` (`.env.stage` and `.env.prod` set neither) says there is no sandbox API for it, rather than
mixing one cluster's buckets with another's gateway.

### Experimental: Agents

The Agents pages (`src/applications/Agents`) are not in the console: `src/applications/index.ts` leaves them out. What
is left is on the Access page: its "S3 credential" section, opened with `?experimental=agents`
(`/access-tokens?experimental=agents`, where the public docs link), is "Agent definitions in your bucket", with the
bucket to pick and the `cere login` line for `cere agent push`. Both create the same credential. `features.agents` in
`/config.js` and `VITE_FEATURE_AGENTS` are ignored.

### Signing in

The SSCP wallet signs in with a passkey, which a browser offers only on https, and the devnet wallet accepts a
framed sign-in only from the origins it lists (`https://localhost:5173`, `https://localhost:3000`,
`https://localhost:3002` among them). Serve the console over https on one of those ports with a local certificate
(for example from `mkcert localhost`):

```
DEV_HTTPS_CERT=$HOME/.certs/localhost.pem DEV_HTTPS_KEY=$HOME/.certs/localhost-key.pem \
  npm run start -w apps/developer-console -- --port 5173 --strictPort
```

Over plain http the wallet falls back to a popup (`transport downgraded to "popup"`), and a passkey prompt does not
appear.

**Signing in to an existing wallet** uses the framed path above. **Creating a wallet** ("Create a new wallet")
always opens the wallet in a popup window, also over https on a listed port: browsers (Safari) refuse to create a
passkey inside a cross-origin frame, so `@cef-ai/wallet` runs registration in a popup by design. The popup asks for
an email address, sends a one-time code to it, and then creates the passkey on this device. So a first sign-in
needs a mailbox you can read.

### The development view (`?account=`), without a wallet

A local `npm run start` (never a built console) also opens with `?account=<hex public key>`, for example
`https://localhost:5173/sandboxes?account=f67c…c68e`. It shows that account without signing in, and has **no
wallet**: the Sandboxes and Agents pages say so in a banner, and read through the compute gateway with the COMPUTE
token this browser already holds for the account's bucket (the console's own cache, filled by a wallet sign-in
earlier). Everything that needs a wallet signature is turned off there and says why: Create token and Create S3
credential (CLI access), and reading or saving agent definitions in the account's storage buckets. It is a tool for
working on the pages, not a way to sign in.

- You should be able to see the Welcome page

  ![Welcome page](./public/images/welcome-screen.png)
