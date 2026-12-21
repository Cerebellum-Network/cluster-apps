## Release Notes:

### vNext

- [Developer Console] Every command, snippet and docs link is for the cluster the console runs on, not devnet: the cluster's domain is `clusterDomain` in `/config.js` (optional), else the console's own host minus `developer.`. The CLI sign-in is `cere login --url <domain> --profile <slug of clusterName> --default` (cere 0.2.0), with the cere 0.1.x line (`--api-url https://api.<domain> --console-url https://developer.<domain>`) under it; the docs are one site for the whole network (`https://docs.compute.dev.ddcdragon.com`, unless `docsUrl` is set), each link with `?cluster=<domain>`, and the coding-agent setup prompt on the cluster's own `<docs>/md/<domain>/agent-setup.md`; the compute gateway defaults to `https://api.<domain>`, so Dragon 1 testnet and Dragon 2 testnet are told apart; the S3 credential's `AWS_REGION` is the region the gateway gave it (`us-west-1` on the testnets), not a fixed `eu-central-1`; Access shows `CERE_API_URL=https://api.<domain>` for CI; the inference API is shown on the cluster's API host everywhere, `https://api.<domain>/inference` with the inference gateway's own paths under it: the OpenAI base URL `…/inference/openai/v1`, the Anthropic and Claude Code base URL `…/inference/anthropic` (also the agents' model), speech to text on `…/inference/openai/v1/audio/transcriptions` (the OpenAI audio API, no more plain-HTTP endpoint), Home's agent guide and the Agents examples (research, sre; langgraph dropped) with their model key bound to `api.<domain>` (`cere secret set ddc-inference --from-login --host api.<domain>`); the S3 endpoint is `https://s3.<domain>`. The console's own calls keep the configured `inference.gatewayUrl` (`<gatewayUrl>/api/v1/models`, `/limits`, `/metrics`; it may be `https://api.<domain>/inference`) and `storage.ddcS3GatewayUrl`. Needs `api.<domain>` to strip `/inference` before forwarding to the inference gateway
- [Developer Console] The cluster's own name, not a built-in "Dragon 1": the header says "Developer Console" with a green "Connected to <name>" chip (only the name below 1200 px wide), and the sign-in page shows the same chip, on its own line under the title. The name is `clusterName` in `/config.js` (cef-ai-ansible `developer_console_cluster_name`), e.g. `Dragon 2 (TESTNET)`; `VITE_DDC_CLUSTER_NAME` for a local build. Unset, there is no chip, and the Custom plan card and the external models' note say "this cluster"
- [Cluster Console] Provider: Add a machine lists every machine the operator allows, those that cannot be rented greyed with the operator's reason (out of capacity, weights volume in use, ...) and not selectable, with a warm / cold / unknown start badge and the models already on the machine's weights volume; new Weights volumes page (list with size, use, region, attached host, cost and models where the cloud says; New volume, Grow and Delete with confirmation, each only as the volume's `actions` list it). Needs Inference Operator with the offers contract (ddc-node #1648) and `/api/v1/cloud/volumes`
- [Developer Console] Billing says what the Payment Service now reports: an overdue plan fee has a "Pay now" button to Stripe's page (the bank's confirmation included), and every Add card / Replace card button (Billing, the account bar, the credits chip) says the new card is charged for it before leaving for Stripe, while a `?card=1` link stops at Billing instead of going on; Add funds offers at most what today's limit leaves; notices for a payment on hold, a payment that didn't reach the balance and a suspended account (top-ups, plan changes and new cards off, the card check in `useAddCard` for all three buttons); auto top-up says when it waits for the day's limit; a refunded or disputed top-up is no longer shown as money added. Needs the Payment Service of ddc-node #1677
- [Developer Console] A saved-card top-up whose answer was lost is no longer charged twice after a page reload: its idempotency key is kept in the browser, and Add funds offers the same amount again and says it was charged once
- [Developer Console] Plans (D30): Change plan dialog with the plan cards (Free, Pro, and a Custom card per plan the cluster offers by "Talk to us") and a confirm step with the first, prorated fee before Stripe Checkout; the plan card on Billing (fee, next fee, a move at the period's end, a failed fee); the plan line with "See plans" on Inference; the plan badge in the header and the plan in the account menu. Needs payment-service with plans (GET /v1/plans, PUT /v1/accounts/{account}/plan); the "Talk to us" address comes from GET /v1/plans (`custom`, set on the Cluster Console's Plans page), and the sign-in page and the Usage limit notice use it too
- [Developer Console] Plans on the bill, the parts that outlive the old bill view: a month's plan fee and the plan's included use from payment-service's payment `reason` (`planFees`): the month card says "Pro plan, December · paid by card · $50.00", and Transactions lists "Plan fee" (paid by card, not from the balance) and "Plan credit" (included use, added to the balance) from the Payment Service's `plan_fee` / `plan_credit` rows, and "Credit" (a sign-up or card trial, or one the cluster gave, by its `reason`) from its `credit` rows, so every increase of the balance has a row; tabs stay All | Top-ups | Charges
- [Developer Console] Plans everywhere the mockups have them: the plans on the sign-in page (Choose asks to sign in or create a wallet, then opens that plan's confirm step on Billing), the credit to try stated from the cluster's own amounts the same way on the sign-in page and in Change plan (on the free plan, to an account with no card yet), the storage quota on Storage and the monthly delivery allowance on Delivery (the plan's allowance; there is no per-account usage figure yet), and "Upgrade plan" turned on in the Usage limit notice
- [Developer Console] Change plan between paid plans: a dearer one goes through a confirm step with the difference for the rest of the month, charged to the plan's card (a declined card leaves the plan as it was); a cheaper one starts on the 1st
- [Developer Console] Plan review fixes (#201): after a plan's Checkout, Billing and the header read the account every 3 s (up to 30 s) until it is on the plan, and say "included use" only for a plan that has some; a move up the bank wants confirmed (3-D Secure) sends the developer to Stripe's page for it, and the page waits for the plan (also when the tab comes back into view); a move down goes through a confirm step that says what the account has from when; refused changes say what happened by the Payment Service's error code, never its text; a plan off the catalogue (retired, or set by the cluster) shows by its own name and terms (`plan_terms`), with no price claim unless the card pays it, and a paid plan from there goes through Checkout or a move as `plan_paid_by_card` says; a failed plan load offers Retry; a failed fee offers Replace card, and an ended plan says so; the account and the plan catalogue load once for the header, the account menu and the page (a shared cache); a sign-in that ends without a wallet drops the plan chosen on the sign-in page, and a deep link or Stripe return wins over it; a Checkout given up (cancelled, or left for a card) no longer names a later payment: every return from Stripe clears both marks, and each Checkout drops the other's; a failed account read on Billing says what to do, never the service's text
- [Cluster Console] Plans (M15): the plan catalogue edited in place (fee, included use, account-wide and per-model inference limits, storage, delivery, on sale, sell up to) with the unsaved-changes bar, a new version or a setting per change, Add plan, rename and retire; the paying plans checked against the cluster's model capacity and storage at the overcommit mark (a warning, never a block); a plan not offered takes the cluster team's e-mail its "Talk to us" goes to. The page calls the Payment Service's `/v1/admin/plans` routes itself with the manager's delegation token (the backend stays read-only; its `/api/v1/capacity` gives each model's capacity — what its nodes serve, unless the manager overrides it — the overcommit and the storage capacity in user bytes — the backend's setting, else the disk × the cluster's erasure coding on chain — and each figure says where it comes from). A plan's cap on a model is resolved as the inference gateway does: exact id, exact name, patterns longest first, `*` last, per id: a model served as several ids takes the cap on each, as the gateway counts. A source `/capacity` could not read is shown, not left loading: the disk's metrics, the blockchain, or the resource manager (then only the models set in the backend are checked)
- [Cluster Console] Plans review fixes (#206): a save first reads the plans again, and a column someone else changed since its edit began is not saved but rebased (your edits on top of theirs) for you to check; a change saved drops its Idempotency-Key, so the same change made again later is applied; retiring a plan accounts are on asks to confirm and retires it anyway (`force`), the accounts keeping it and its fee until they move; a failed change says "Sign in again" for 401 and that the wallet is not the manager's for 403; the capacity check names plans that leave a served model with no limit, and says accounts with their own limits count at their plan's; model caps other than "*" say they are set when the plan is created; no roadmap id on the page
- [Cluster Console] Plans: new limits reach the accounts on a plan at once and a new fee or included use at their next fee on the 1st (Payment Service publishes an interim version — the new limits at the fee paid now — when both change); the confirm step and the page say which applies when
- [Cluster Console] v0.1.0: new app for the cluster manager: SSCP wallet challenge sign-in with roles from the blockchain; Overview, Nodes, Customers, Revenue, Storage, Delivery, Inference, Sandboxes (with the outbound requests log) and Data sources from the cluster's console backend; missing sources shown as missing
- [Cluster Console] Customers by email: buckets grouped by their owner on the blockchain and named by the email the account registered with (Payment Service `GET /v1/admin/accounts`, read with a wallet delegation token from sign-in); Customers counts every service read per customer, not sandboxes alone: inference (requests, tokens, GPU units) and sandboxes (vCPU-hours, GiB-hours) priced in dollars at the cluster's unit prices (Payment Service `GET /v1/prices`); registered accounts with no use in the same table; search by email, name, key or bucket, filters by activity and service, every column but Deposit sorted from its header both ways, 25 rows a page, CSV of the customers shown; a Refused column (inference refused with 429 at the customer's limit or with the model full, and the peak at once, from the gateway's per-bucket meters); a Deposit column (dollars left, CERE put on directly, days it lasts at the period's spend, called out under 14) read for the rows shown; no "Largest by spend" panel (sort by Spend instead). A customer's page (`/customers/:key`): plan with Change plan (`PUT /v1/admin/accounts/:account/plan`, not for an account paying by card), deposit, spend, use, limits (the plan's, the customer's own, what applies) set or put back on the plan's by the manager, use per bucket, transactions of the last 12 months by type, a page at a time (Payment Service `GET /v1/admin/accounts/:account`, `.../limits`, `.../transactions`); new `paymentUrl` runtime config
- [Developer Console] The sandboxes the console's guides start carry an `agent=<name>` label: `agent=langgraph` in Home's "Deploy an agent" (CLI and Python), `agent=quickstart` in the Sandboxes quickstart and its "Run the example" (was `app=console-quickstart`). The Access page's S3 credential is for any S3 client; "Agent definitions in your bucket" and its `cere login` line show only with `?experimental=agents`, where the docs link

### [Developer Console] v0.17.0

- Replace hints with react-tour
- Add download indicator
- Add 'Max' button in top-up input, add validation and low balance handling

### [Developer Console] v0.16.0

- Onboarding adjustments 

### [Developer Console] v0.15.0

- Fix analytics events about new user sign ups

### [Developer Console] v0.14.0

- Fix indexed bucket stored bytes

### [Developer Console] v0.13.0

- Added mailjet
- Fix user sign ups tracking

### [Developer Console] v0.12.0

- Enable manual onboarding flow when auto-onboarding is turned off

### [Developer Console] v0.11.0

- Add onboarding feature flag and disable it on all envs
- Extend DDC errors in Sentry with extra information

### [Developer Console] v0.10.0

- Improve faucet security

### [Developer Console] v0.9.0

- Fixed bucket refetching

### v0.8.2

- Fix issues from Sentry report

### v0.8.1

- Make it possible to run an app from subfolder

### v0.8.0

- Restructure the project to support multiple applications
- Add Global Access Management application

### v0.7.2

- Removed block with error message

### v0.7.1

- Added block with error message

### v0.7.0

- Add file upload sentry event
- Show error on UI side if user tries to transfer more tokens than they has
- Fix default folder creation logic
- Fix user flow if something went wrong during onboarding

### v0.6.0

- Fix links for share and download file

### v0.5.2

- Fixed login page layout

### v0.5.1

- Fixed tour visibility

### v0.5.0

- Updated DDC SDK to fix file upload issues after re-login
- Added configurable Cere Wallet app contact email
- Track utm params
- Updated UI
- Added empty folder creation
- File upload quest is reset for the second logged in user
- Use real history data in metrics on UI

### v0.4.1

- Fix mobile overlay

### v0.4.0

- Fixes and improvements

### v0.3.4

- Fixed opening fist created bucket

### v0.3.3

- Fixed congratulations message text

### v0.3.2

- Added overlay for mobile with discord
- Web3Signer not ready errors in Sentry
- File upload quest

### v0.3.1

- Added link to guide for token based access
- Fixed file uploading and bucket's size

### v0.3.0

- Updated Cere Wallet integration to not trigger 3rd party wallets during connect

### v0.2.1

- Added guides
- Added CNS Record cache control option

### v0.2.0

- Update markdown integration + error reportings

### v0.1.0

- Prepared new version of app

### v0.1.1

- Added analitycs flags

### v0.1.2

- Fixed single file upload
