# Release import (SCRUM-91)

Covers SRS F1 (import one release, read all accessible pages, keep unknown
estimates and links visible) and PRD T8 (no sample data in live mode). F9 here is
only "select one release"; portal prerequisites and invitations are SCRUM-90.

## What it does

- **Import release** inside the Sela project page (Custom UI,
- Resolver operations `provider.listReleases` and `provider.importRelease`
  (`src/index.ts`, handled in `src/release/handlers.ts`). The project comes from
  the page context and the account id from the Forge runtime, never from the
  page payload.
- Provider role on the server (N1, `src/access/provider.ts`): only the Sela
  project pages may call `provider.*` (the JSM portal module is denied), and the
  acting user must be a Sela provider for the project. Proposed rule: Jira
  reports both Browse Projects and Administer Projects. Browse alone is denied
  as `not_provider` before any release or issue data is read. The rule is one
  function, `isProvider()`, so the team can change it in one place.
  The module check reads `extension.type` (and `moduleKey` if present). The Forge
  resolver reference does not list `moduleKey`, and neither field is proven on a
  live site yet; a `wrong_module` denial shows the values received. The Jira
  role check, made as the acting user, is the real enforcement.
- Every Jira call uses `asUser()`, never `asApp()`. Order: project visible →
  Browse Projects (`/rest/api/3/mypermissions`) → release belongs to the project
  → `POST /rest/api/3/search/jql` with `nextPageToken` until `isLast`.
- Results: `imported`, `denied` (401/403/404, no Browse Projects, release hidden
  or in another project) or `failed` (5xx, 429, bad input). An empty release is
  `imported` only after the access check passed.
- Estimates: original and remaining hours (time tracking) and story points (every
  story points field on the site, looked up by id; first numeric value wins). Each one is `null` and listed in `estimate.unknown` when
  missing. A real `0` stays `0`.
- Sample mode reads the Atlas fixture only. The live port is never built, and
  the port has no write methods. The manifest is read-only (`read:jira-work`).

Files: `src/release/types.ts` (payload), `live.ts` (adapter), `sample.ts`,
`source.ts` (mode switch), `boundary.ts` (maps to shared `IssueSnapshot`),
`test/release-import.test.ts`, `docs/examples/release-import.example.json`.

## Deploy to the development environment

Run these on your machine. Development only, never `-e production`.

```
npm ci
npm run check                 # typecheck + unit tests
npm run build:forge           # builds both UIs, emits JS, smoke-checks the manifest handler
forge login                   # you, with your own account
forge register                # NEW app only; otherwise use the existing registered app ID locally
forge lint
forge deploy -e development
forge install -e development --site <test-site>.atlassian.net --product jira
```

## Reproduce the live read

1. On the test site, create a project (for example key `SL`) and a release.
2. Add a few issues to the release: some with original/remaining estimates or
   story points, at least one with none, and one "Blocks" link (one of them to
   an issue outside the release).
3. Open the project, choose **Sela** in the sidebar, press **Import release**
   access when Forge asks (this is the asUser consent).
4. Pick the release and press **Import release**. Every issue is listed. Missing
   estimates show **Unknown**, and the summary line counts pages, unknown
   estimates and outside links.

Pagination over many pages is proven by the unit tests (page size 100). A live
check needs more than 100 issues in the release.

## Reproduce the permission denial

Not yet verified on a live site.

**Main check: a non-provider with Browse access (PR #11 review).**

1. Give a second test account (user B) Browse Projects in the project but not
   Administer Projects (for example the Member role, not Administrator).
2. User B opens **Sela** → **Import release** and allows access when Forge asks.
3. Expected: **Access denied** on load, reason `not_provider`, and no release
   list or issue table. Switching to sample data still works.
4. Take a screenshot for the SCRUM-91 evidence.

**Second check: Browse access removed while the page is open.** Expected: a
user without Browse Projects cannot open the project page at all, because Jira
blocks it before the app runs. To show the app's own denied state:

1. Use a provider test account (user C) or user B with Administer Projects.
2. They open **Sela** → **Import release**, allow access when Forge asks, and load
   the release list once, so the consent prompt is out of the way.
3. An admin removes their Browse Projects for that project (permission scheme
   or project role).
4. They press **Import release** (or **Check access again**). Expected: the
   page shows **Access denied** with the reason (`project_not_visible` or
   `no_browse_permission`) and the Jira status. The earlier list is cleared, and
   an empty list never stands in for a denial.
5. Take a screenshot of steps 2 and 4 for the SCRUM-91 evidence.

## Notes for the solver owner (Fadil)

- The payload carries totals; the per-skill split stays provider input in
  `CapacityPlan`. `toIssueSnapshots()` maps to the shared `IssueSnapshot`.
- `ApiErrorCode` has no code for Jira outages (5xx/429). The adapter returns
  `failed` rather than `ACCESS_DENIED`. Suggest adding a code such as
  `UPSTREAM_UNAVAILABLE`.
- Suggest adding `provider.listReleases` and `provider.importRelease` to
  `ApiContract`. `src/shared/*` is unchanged in this branch.
- The provider rule (Browse + Administer Projects) is a proposal, since the specs
  leave the identity path open. Changing it means editing `isProvider()`.
  Suggest adding `role: 'provider'` entries for both operations to
  `ApiContract` / `OPERATION_ROLES`.

## Judge path: live Jira release → compare trade-offs

1. Use a dev or production installation from this exact candidate. In a small Jira project, make an unreleased version with 2–4 estimated issues and optionally one without an estimate. Assign them to the version.
2. Open **Sela → Import release** as the project's provider and pick that version. The issue count and keys should match Jira.
3. In **Can this change fit?**, try 6 hours required, 2 spare, up to 4 extra at $100/h. Compare the option to buy hours and keep the existing scope with the option to move eligible issues. Change a Jira remaining estimate, run the comparison again, and verify that the options change.
4. This is a read-only, single-capacity-pool snapshot. It does not assert calendar fit, actual staffing, client approval, or Jira writeback. Unknown estimates and unresolved dependencies cannot count as savings.
5. Rehearse again as a browse-only non-provider on a site where that role truly cannot administer the project. Record denial separately. Share the validated production install only after an external admin can install and open it; the browser-local Vercel demo is not an install link.
