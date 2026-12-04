## Release Notes:

### vNext

- [Cluster Console] v0.1.0: new app for the cluster manager: SSCP wallet challenge sign-in with roles from the blockchain; Overview, Nodes, Customers, Revenue, Storage, Delivery, Inference, Sandboxes (with the outbound requests log) and Data sources from the cluster's console backend; missing sources shown as missing
- [Cluster Console] Customers by email: buckets grouped by their owner on the blockchain and named by the email the account registered with (Payment Service `GET /v1/admin/accounts`, read with a wallet delegation token from sign-in); Customers counts every service read per customer, not sandboxes alone: inference (requests, tokens, GPU units) and sandboxes (vCPU-hours, GiB-hours) priced in dollars at the cluster's unit prices (Payment Service `GET /v1/prices`); registered accounts with no use in the same table; search by email, name, key or bucket, filters by activity and service, every column but Deposit sorted from its header both ways, 25 rows a page, CSV of the customers shown; a Refused column (inference refused with 429 at the customer's limit or with the model full, and the peak at once, from the gateway's per-bucket meters); a Deposit column (dollars left, CERE put on directly, days it lasts at the period's spend, called out under 14) read for the rows shown; no "Largest by spend" panel (sort by Spend instead). A customer's page (`/customers/:key`): plan with Change plan (`PUT /v1/admin/accounts/:account/plan`, not for an account paying by card), deposit, spend, use, limits (the plan's, the customer's own, what applies) set or put back on the plan's by the manager, use per bucket, transactions of the last 12 months by type, a page at a time (Payment Service `GET /v1/admin/accounts/:account`, `.../limits`, `.../transactions`); new `paymentUrl` runtime config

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
