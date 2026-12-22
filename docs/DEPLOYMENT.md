# Sela deployment and rollback runbook

App: **Sela**, Forge app id `ari:cloud:ecosystem::app/5d89b4f4-3ab4-4d33-ac4c-29e55fea6a14`.
Demo site: `sela-demo.atlassian.net` only.

| Environment | Id |
| --- | --- |
| development | `b003081c-c205-42ef-9905-2d4f1b8b25f1` |
| staging | `a169427a-3168-444a-8082-e395a048fbbd` |
| production | `af50eb1e-d978-4004-9890-a6e24fe8a9f8` |

## What runs where

| Part | Where | Notes |
| --- | --- | --- |
| Provider page | `jira:projectPage` (`static/provider/build`) | Opens the latest open request of the project |
| Client panel | `jiraServiceManagement:portalRequestDetail` (`static/client/build`) | `unlicensedAccess: customer, unlicensed` |
| Resolver | `src/index.ts` bundled to `src/generated/index.js` by esbuild | Forge's bundler cannot resolve the repo's `.ts` import paths, so the backend is pre-bundled |
| Live logic | `src/live/` (engine, store, Jira ports, baseline) | Plain TS, unit tested in `test/live-engine.test.ts` |
| State | Forge KVS (`storage:app`) | One record per JSM request (`sela:req:<key>`), project index, site config, short-lived locks |

Scopes: `read:jira-work`, `write:jira-work` (fixVersions only, as the acting provider), `storage:app`.

## Environment variables (no secrets in the repo)

| Name | Used by | Purpose |
| --- | --- | --- |
| `FORGE_EMAIL` | CI deploy | Atlassian account of an app contributor |
| `FORGE_API_TOKEN` | CI deploy | API token of that account (GitHub secret) |
| `JIRA_EMAIL`, `JIRA_API_TOKEN` | `scripts/seed-demo-site.ps1` | Asked interactively; the token is never written to disk |
| `SELA_CLIENT_EMAIL` | seed script | Client test identity (must differ from the provider account) |
| `VITE_SELA_DATA` | UI builds | `sample` forces sample mode; unset inside Forge means live |

## Build and deploy

```
npm ci
npm run check        # backend + UI typecheck and tests
npm run deploy:dev   # build backend + UIs, forge deploy -e development
forge install -e development --site sela-demo.atlassian.net --product jira --non-interactive --confirm-scopes
# after testing on development:
npm run deploy:prod
forge install -e production --site sela-demo.atlassian.net --product jira --non-interactive --confirm-scopes
```

New scopes need `forge install --upgrade -e <env> --site sela-demo.atlassian.net --product jira`.
Logs: `forge logs -e development --since 30m` (resolver errors are logged as `sela <op> failed: ...`, without payloads).

Forge CLI 16.x needs Node 24.22.1+; with Node 24.19 use `@forge/cli@14.2.0`.

## Seed the demo site

`powershell -ExecutionPolicy Bypass -File scripts/seed-demo-site.ps1` creates or reuses project AT
"Atlas", releases "Launch <today+8>" and "Next", the seven Atlas features with remaining estimates,
"Advanced reports" (no release), a JSM customer for the client identity and a portal request in SR
linked to the AT issue. It refuses any site other than `sela-demo.atlassian.net`.

## Rollback

Forge keeps every deployment; there is no `forge rollback`. To roll back:

1. `git checkout <last good commit>` (tags or the PR merge commit).
2. `npm ci && npm run deploy:prod` (or `deploy:dev`).
3. Verify with `forge logs -e production --since 15m` and a provider page load.

Stored records are versioned (`LiveRecord.v`); a rollback to a build that predates a record format
change must keep reading `v: 1`. To reset one demo request, raise a new portal request (records are
keyed by request); stored records are never deleted by a code rollback.

## Known limits

- One provider project per site: the first provider to open Sela binds the site to that project.
- Skill split, daily burn, spare hours and rates are Sela provider settings seeded from the Atlas
  reference (`src/live/baseline.ts`), listed in `capacityPlan.overrides` when a default fills a gap.
  Jira supplies releases, issues, statuses, Blocks links, fix versions and remaining estimates.
- Live sync polls a per-request sequence number every 8 s while the page is visible.
