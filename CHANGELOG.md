## Release Notes:

### vNext

- [Cluster Console] Plans (M15): the plan catalogue edited in place (fee, included use, account-wide and per-model inference limits, storage, delivery, on sale, sell up to) with the unsaved-changes bar, a new version or a setting per change, Add plan, rename and retire; the paying plans checked against the cluster's model capacity and storage at the overcommit mark (a warning, never a block); a plan not offered takes the cluster team's e-mail its "Talk to us" goes to. The page calls the Payment Service's `/v1/admin/plans` routes itself with the manager's delegation token (the backend stays read-only; its `/api/v1/capacity` gives each model's capacity — what its nodes serve, unless the manager overrides it — the overcommit and the storage capacity in user bytes — the backend's setting, else the disk × the cluster's erasure coding on chain — and each figure says where it comes from). A plan's cap on a model is resolved as the inference gateway does: exact id, exact name, patterns longest first, `*` last, per id: a model served as several ids takes the cap on each, as the gateway counts. A source `/capacity` could not read is shown, not left loading: the disk's metrics, the blockchain, or the resource manager (then only the models set in the backend are checked)
- [Cluster Console] Plans review fixes (#206): a save first reads the plans again, and a column someone else changed since its edit began is not saved but rebased (your edits on top of theirs) for you to check; a change saved drops its Idempotency-Key, so the same change made again later is applied; retiring a plan accounts are on asks to confirm and retires it anyway (`force`), the accounts keeping it and its fee until they move; a failed change says "Sign in again" for 401 and that the wallet is not the manager's for 403; the capacity check names plans that leave a served model with no limit, and says accounts with their own limits count at their plan's; model caps other than "*" say they are set when the plan is created; no roadmap id on the page
- [Cluster Console] Plans: new limits reach the accounts on a plan at once and a new fee or included use at their next fee on the 1st (Payment Service publishes an interim version — the new limits at the fee paid now — when both change); the confirm step and the page say which applies when
- [Cluster Console] v0.1.0: new app for the cluster manager: SSCP wallet challenge sign-in with roles from the blockchain; Overview, Nodes, Customers, Revenue, Storage, Delivery, Inference, Sandboxes (with the outbound requests log) and Data sources from the cluster's console backend; missing sources shown as missing
- [Cluster Console] Customers by email: buckets grouped by their owner on the blockchain and named by the email the account registered with (Payment Service `GET /v1/admin/accounts`, read with a wallet delegation token from sign-in); "Registered, no sandbox use" lists accounts with no use in the period; new `paymentUrl` runtime config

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
