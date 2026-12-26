# Repository Guidelines

## Keeping This Guide Current

Treat `AGENTS.md` as living project documentation. Whenever an implementation change adds, removes, renames, or reorganizes modules, commands, tests, deployment paths, API contracts, storage schemas, authentication boundaries, or contribution requirements, update this guide in the same commit or pull request. Review every referenced path and command before merging so this file always describes the latest implementation rather than an earlier design.

## Project Status

This package contains the D1-backed V1 synchronization service. The SaltNet web client lives in `src/components/integrations/sync/` in the main repository. Validate the standalone tree as well as the pnpm workspace. Local tests do not verify live deployment or browser behavior.

## Purpose and Repository Boundary

SaltNet Sync is the self-hosted cloud synchronization service for SaltNet.

- This package owns the Cloudflare deployment, server-side data model, authentication boundary, synchronization API, migrations, and service tests.
- The SaltNet web app owns browser persistence, the sync client, binding and conflict-resolution UI, and user-facing security warnings.
- Contract changes that affect both sides must update shared documentation, types, compatibility handling, and tests on both sides.

Do not move unrelated SaltNet frontend or rendering-service behavior into this package.

## Confirmed Product Contract

A sync account represents all user-generated SaltNet data stored by one browser, not one game player. One sync account may contain many game players.

The server generates a unique sync account ID in the canonical form `XXXX-XXXX`, where each `X` is an ASCII digit or uppercase letter. The ID identifies an account for device binding but is not an authentication secret.

The synchronized state includes:

- all game players, their ordering, settings, profile data, and current score data;
- B50 data, rating history, and the complete score-history event set;
- favorites and SaltNet display settings;
- Nearcade settings;
- third-party credentials for Diving Fish, LXNS, Nearcade, and similar integrations.

Do not synchronize reproducible application data such as music metadata, collection metadata, derived chart sorting, cover images, PWA assets, or runtime caches.

When new persistent client data is introduced, explicitly classify it according to whether it is user-generated and must survive across devices. Never silently omit new user-generated data from the sync contract.

## Binding and Replacement Semantics

The first device creates a sync account and uploads a complete initial snapshot. Account creation is not complete until that snapshot has been stored consistently.

A later device binds with the service URL, deployment access token, and sync account ID. During initial binding it must explicitly choose one of these operations:

- replace local synchronized state with the cloud snapshot; or
- replace the cloud state with the complete local snapshot and create a new cloud version.

Both replacement directions must be transactional across player data and score history. A force replacement must still guard against a cloud version change that occurred after the user made the choice.

## Versioning and Synchronization Invariants

- The cloud is the global source of truth.
- The server exclusively assigns monotonically increasing cloud revisions.
- A device stores its last synchronized base revision and durable pending operations.
- Offline devices must not mint independently comparable global revisions.
- Every upload identifies the base version it was created from.
- Conditional writes or equivalent compare-and-swap behavior must prevent stale overwrites.
- Operation identifiers must make retries idempotent.
- Deletes must be represented by tombstones or equivalent versioned state until every relevant device can observe them.
- A reconstructable cloud snapshot must always be equivalent to a complete export of the synchronized SaltNet state, even if transport and storage use incremental changes.

Do not use client wall-clock timestamps as the sole conflict or ordering authority.

## Merge and Conflict Policy

Attempt a three-way merge against the shared base before reporting a conflict. Different cloud revisions do not automatically imply a user-visible conflict.

Automatically merge independent player changes, independent fields, additions, favorites changes, settings changes, and append-only score-history events. Score-history events require stable logical identities and deterministic deduplication.

Require user resolution only when intent cannot be preserved safely, such as divergent edits to the same field, delete-versus-edit races, divergent renames of the same favorite list, or a concurrent cloud change during an explicit full replacement.

Present multiple unresolved conflicts in one consolidated workflow with batch actions. Do not produce a sequence of per-player modal prompts.

Complete score history is synchronized across every device. Clearing history must advance a history generation or write an equivalent tombstone so stale offline events cannot resurrect cleared history.

## Authentication and Security

V1 uses a deployment-wide access token. Per-account keys are intentionally deferred, but the architecture must preserve separate authentication and authorization layers. Request authentication should produce a principal, and account access should be checked independently so future account keys, device credentials, or scoped permissions can be added without changing the core sync format.

Sync account IDs are identifiers, not secrets. Never rely on account ID entropy as the only authorization control.

Synchronized data includes third-party credentials. Authentication does not provide end-to-end encryption, and the self-hosted service operator can read server-side data. Keep that behavior explicit in API and deployment documentation, and require a clear warning in the SaltNet client before sync is enabled.

Never commit deployment tokens, third-party credentials, local Wrangler state, database exports, or other secrets.

## Project Structure and Commands

- `src/index.ts` is the Worker entry point and HTTP router.
- `src/auth.ts` authenticates deployment Bearer tokens and preserves a separate account-authorization boundary.
- `src/protocol.ts` unwraps plain-text requests and validates entity row headers and request limits. Row bodies are never parsed.
- `src/store.ts` owns the D1 statements: conditional commits, staged uploads, and size-bounded change pages.
- `src/account-id.ts` generates and normalizes canonical sync account IDs.
- `migrations/` contains ordered D1 migrations. `0003_entities.sql` drops the earlier whole-snapshot tables without migrating them and creates `accounts`, `entities` and `uploads`.
- `tests/` contains Worker-runtime Vitest tests.
- `wrangler.jsonc` is the source of truth for Worker configuration and compatibility settings.
- `package.json` describes `ACCESS_TOKEN` and `DB` for the Deploy to Cloudflare form. Its deployment script must apply remote D1 migrations through the `DB` binding before publishing the Worker.
- `.dev.vars.example` declares secrets requested by Deploy to Cloudflare and used for local development. Never put a real value in this example file.
- `worker-configuration.d.ts` is generated by Wrangler, ignored by Git, and must be regenerated after any binding or compatibility change.
- Build output, local Wrangler state, dependencies, generated runtime types, and local secrets are ignored by Git.

Use pnpm from the Worker directory:

- `pnpm install` installs dependencies.
- `pnpm dev` starts the local Wrangler development server.
- `pnpm types` regenerates Worker runtime and binding types.
- `pnpm check` regenerates types, type-checks the project, and verifies formatting.
- `pnpm test` regenerates types and runs the Worker-runtime Vitest suite.
- `pnpm build` performs a Wrangler dry-run bundle into `dist/`.
- `pnpm db:migrate:local` applies pending migrations to the local D1 database.
- `pnpm db:migrate:remote` applies pending migrations to the configured remote D1 database; do not run it without explicit authorization and a reviewed database binding.
- `pnpm run deploy` applies pending remote D1 migrations through the `DB` binding and then deploys the configured Worker; do not run it without explicit authorization and configured production resources.
- `pnpm format` formats tracked source and documentation files.

`pnpm run deploy:guided` uses a user-supplied D1 UUID and a local secret file. Never run remote deployment during checks.

Keep Cloudflare-specific adapters at the infrastructure boundary. Keep merge rules, version checks, validation, and protocol types independently testable wherever practical.

## One-Click Deployment Contract

The README's Deploy to Cloudflare button targets the generated sync-worker branch of realtvop/SaltNet. Keep the root project independently deployable: Cloudflare must be able to infer the D1 binding from `wrangler.jsonc`, the required `ACCESS_TOKEN` secret from `.dev.vars.example`, binding descriptions from `package.json`, and build/deploy commands from package scripts.

The one-click deployment must leave a usable service after one successful flow. Remote migrations therefore run as part of `pnpm run deploy` and must reference the `DB` binding rather than a user-selectable database name. Do not add a manual post-deployment initialization requirement without updating the public README and clearly explaining why it cannot be automated.

## Implemented HTTP Contract

- `GET /health` is public and reports service/API health.
- CORS preflight is public so browser clients can send authorization headers.
- Every `/v2` operation requires `Authorization: Bearer <ACCESS_TOKEN>`, or the plain-text form below.
- To avoid a CORS preflight per URL, any `/v2` operation can also be sent as a `POST` with `Content-Type: text/plain`, no `Authorization` header, and `{"method":"GET|POST|PUT","accessToken":"..."}` as the first body line, followed by the real body. The URL is unchanged. The client uses this form and falls back to the `Authorization` header when a Worker deployed earlier answers 401.
- `POST /v2/accounts` creates an empty account. Its client-provided `requestId` is idempotent.
- `GET /v2/accounts/:id/changes?after=N` returns the rows changed after revision `N`; `after=0` is a full download. `kind`, `key` and `part` continue from a page's `next` cursor. A page holds at most 1000 rows and about 2 million characters. The client restarts if the revision changes between pages.
- `POST /v2/accounts/:id/commit?base=N&op=ID` writes one request's rows as revision `N + 1`.
- `PUT /v2/accounts/:id/uploads/:uploadId` stages rows that do not fit in one request.
- `POST /v2/accounts/:id/uploads/:uploadId/commit?base=N&rows=R&replace=0|1` commits a staged upload atomically; `replace=1` tombstones every row not uploaded.

Row requests and change responses alternate a JSON header line (`kind`, `key`, `part`, `parts`, `deleted`) with one opaque body line; change responses start with an account metadata line.

The Free plan allows 10 ms of CPU and 50 D1 queries per request. Keep the Worker's work proportional to the request, never to the account size: do not parse row bodies, keep at most 30 rows per write, and commit staged uploads with a fixed number of statements. Every write in a commit is conditional on the account revision. Retrying the latest `op` returns success without writing again.

The client defines the entity kinds (`user`, `history`, `favorite`, `meta`), splits large bodies, performs merges and validates content. Deletions remain as tombstone rows so other devices can observe them.

## Testing Expectations

Maintain focused automated coverage across this service and, where noted, the sibling client for:

- account ID generation, normalization, uniqueness, and validation;
- deployment-token authentication and account authorization boundaries;
- initial snapshot creation and both replacement directions;
- monotonic revisions, conditional writes, and idempotent retries;
- three-way automatic merges and true conflict detection;
- player deletion tombstones and history-generation resets;
- change paging, staged upload atomicity and schema migrations;
- sensitive-field round trips without logging credential values.

Every implementation slice must pass the relevant focused tests plus `pnpm check`, `pnpm test`, `pnpm build`, and `git diff --check` before commit. Do not claim Cloudflare deployment, browser behavior, or end-to-end synchronization from these local checks alone.

## Commit and Documentation Guidelines

Use Conventional Commit messages and keep commits narrowly scoped. Explain protocol, schema, security, or user-visible behavior changes in the relevant documentation. Update `README.md` when deployment steps or product behavior changes, and update this guide whenever contributor-facing paths, commands, boundaries, or verification requirements change.
