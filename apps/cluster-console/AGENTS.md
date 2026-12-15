# AGENTS.md: cluster-console

Conventions: root `CLAUDE.md` and `CONTRIBUTING.md` (PRs against `dev`, Prettier: single quotes, 120 columns, trailing
commas; strict TypeScript; `~/` is this app's `src/`). Tests are Vitest, `*.test.ts(x)` beside the code. Gates, run from
the repo root: `npm run lint`, `npm run check-types -w apps/cluster-console`, `npm test -w apps/cluster-console`,
`npm run build -w apps/cluster-console`.

## Provider role: hosts

Why the Provider role manages hosts here: DDC-specific node bring-up (image, pre-bonded key, registration, weights cache,
preload) hidden behind "Add a machine"; members act without cloud credentials; the autoscaler will make the same call.
Everything else about a cloud account stays in the cloud's own UI. The console is not a cloud console.

Rules, do not break:

- The console is generic. It renders the operator's offers, hosts and each host's `actions` (`extend`, `stop`, `start`,
  `remove`). No cloud names, no per-cloud branches, no logic on provider ids, offer ids (no `:spot` parsing), statuses or
  names to decide what a host can do.
- Never emulate a capability. Show exactly the actions listed (`hasAction` in `src/cloud/hosts.ts`). `actions` missing
  means no lifecycle buttons. A new action or cloud feature starts in the operator, not here.
- Copy must be true for any cloud: say nothing about disks or volumes unless the data has them (an offer's `weights`, a host's `volume_id`, the Weights volumes page). A volume allows exactly the `actions` it lists (`grow`, `delete`); a cloud with `supported: false` gets no New volume. Never grey an offer by anything but `available` and show `unavailable_reason` as sent.
- Stopped-host UI (frozen cost, Start) appears only for status `stopped`.
- Models are the Manager role: Load, Settings, Reload go console-backend, resource manager, node runtime. The Provider
  pages never call the operator about models (it only takes a preload hint when a host is created).
- Operator errors are worded by `describeCloudError` from the `code`; add a code there, do not branch on messages.
