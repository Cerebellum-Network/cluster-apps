## Release Notes:

### vNext

- [Developer Console] Plans (D30): Change plan dialog with the plan cards (Free, Pro, and a Custom card per plan the cluster offers by "Talk to us") and a confirm step with the first, prorated fee before Stripe Checkout; the plan card on Billing (fee, next fee, a move at the period's end, a failed fee); the plan line with "See plans" on Inference; the plan badge in the header and the plan in the account menu. Needs payment-service with plans (GET /v1/plans, PUT /v1/accounts/{account}/plan); the "Talk to us" address comes from GET /v1/plans (`custom`, set on the Cluster Console's Plans page), and the sign-in page and the Usage limit notice use it too
- [Developer Console] Plans on the bill, the parts that outlive the old bill view: a month's plan fee and the plan's included use from payment-service's payment `reason` (`planBill`, `creditLabel`): the month card says "Pro plan, December · paid by card · $50.00", and Transactions lists "Plan fee" (paid by card, not from the balance) and "Plan credit" (included use, added to the balance) from the Payment Service's `plan_fee` / `plan_credit` rows, and "Credit" (a sign-up or card trial, or one the cluster gave, by its `reason`) from its `credit` rows, so every increase of the balance has a row; tabs stay All | Top-ups | Charges
- [Developer Console] Plans everywhere the mockups have them: the plans on the sign-in page (Choose Pro opens Change plan once signed in), the credit to try stated from the cluster's own amount (not a fixed $10), the storage quota on Storage and the monthly delivery allowance on Delivery (from the bills, against the plan), and "Upgrade plan" turned on in the Usage limit notice
- [Developer Console] Change plan between paid plans: a dearer one goes through a confirm step with the difference for the rest of the month, charged to the plan's card (a declined card leaves the plan as it was); a cheaper one starts on the 1st

- [Cluster Console] v0.1.0: new app for the cluster manager: SSCP wallet challenge sign-in with roles from the blockchain; Overview, Nodes, Customers, Revenue, Storage, Delivery, Inference, Sandboxes (with the outbound requests log) and Data sources from the cluster's console backend; missing sources shown as missing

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
