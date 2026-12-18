# Sela architecture and shared contract

Scope: SCRUM-73 (core architecture and proposal workflow) and SCRUM-81 (shared
API and sample fixtures). The specs in Sela-Requirements-V3 are authoritative;
ids below (F1-F14, N1-N4, SM01-SM03, CD01) refer to the PRD and SRS.

## Layout

| Path | What it holds | Forge-free |
| --- | --- | --- |
| `src/shared/types.ts` | CD01 records: Baseline, CapacityPlan, ChangeRequest, OfferRevision/OfferOption, Consent, Execution | yes |
| `src/shared/states.ts` | SM01 request, SM02 revision, SM03 execution transition tables and `nextState()` | yes |
| `src/shared/api.ts` | Operation contract (`ApiContract`, `OPERATION_ROLES`), error codes, provider and client view types | yes |
| `src/shared/redact.ts` | `toClientView()`: builds the client payload by allowlist | yes |
| `src/shared/sample-mode.ts` | `JiraWriter` port, sample writer over a local copy, live-writer guard | yes |
| `src/fixtures/atlas.ts` | Atlas sample (USD): provider view, Dec 19 draft, consents, verified execution | yes |
| `src/solver/` | Solver (SCRUM-83, SCRUM-84): `forecast`, `solve`, `checkPlan`; `toSolverInput()` maps a CapacityPlan to solver input | yes |
| `src/fixtures/atlas-client.ts` | Redacted client fixture, equal to `toClientView(atlasProviderView())` | yes |
| `src/index.ts`, `manifest.yml` | Forge skeleton: project page (provider), JSM portal request detail (client), one resolver | no |

The solver (SCRUM-83, SCRUM-84) reads these types through `src/solver/from-plan.ts`. Consent binding (SCRUM-88) and the Jira writer
(SCRUM-93) build on them and stay in plain TypeScript modules with tests.

## Rules the contract encodes

- **Two views, one request.** The provider page reads `ProviderRequestView`. The
  client portal reads `ClientRequestView`, which only `toClientView()` produces.
  Both carry the same `requestId`, `revisionId` and `optionId`.
- **Client-safe by allowlist (F8, F10, T7, T10).** The client view has no rates,
  hours, schedules, costs, internal notes, Jira issue keys or issue changes.
  Draft revisions and options without a provider-set `customerPrice` are left out.
- **Unknown stays unknown (F1, N4).** `Hours` is `number | null`. A missing rate
  is `null` (hides money, T6). A missing schedule is `null` (hides dates, T6).
- **Money** is integer minor units with an ISO currency, one currency per proposal.
- **Role comes from identity.** Operations are named `provider.*` or `client.*`;
  the server checks site, project, participant and action on every call (N1).
  Unknown ids and other clients' ids both return `ACCESS_DENIED` (F10).
- **Sample isolation (SRS §01, T8).** Every record has `mode`. In sample mode
  `writerFor()` returns the sample writer and never touches the live one. The
  live writer refuses any sample context or record with `SAMPLE_WRITE_BLOCKED`.

## State machines (SRS §05)

- SM01 request: Submitted -> Estimating -> Negotiating -> Agreed -> Resolved.
  Negotiating -> Estimating on a counter, stale or expired revision. Withdrawn
  from Submitted, Estimating or Negotiating only. Agreed -> Estimating on a
  material change after reconciliation.
- SM02 revision: Draft -> Published -> Accepted -> Confirmed. Published ->
  Countered, Withdrawn or Expired. Published, Accepted or Confirmed -> Stale on a
  material change. Published -> Stale comes from SRS §05 "Any material change
  freezes that offer" and PRD §07 (a waiting offer is marked for review).
- SM03 execution: Pending -> Applying -> Checking -> Verified. Failed, Partial or
  Unknown -> Reconciling (provider inspects) -> Applying (retry missing edits
  only) or Checking (readback).

"Superseded" is not a state in SM02. A new revision sets `supersededBy` on the
old one, which is already Countered, Expired, Stale or Withdrawn.

## Atlas sample (User Guide §01)

Release "Launch Dec 23", later release "Next", USD, $100 per extra hour, 2 spare
hours per skill, Payment audit protected, request of 16 backend + 8 frontend
hours (AT-208 Advanced reports). Remaining hours and daily burn match
Sela-Combined.html.

- Dec 18 offer (revision 1, published, $0): defer Usage insights, Bulk import,
  Custom themes and Email digests. With spare time that yields 16 backend and 9
  frontend hours; on Dec 19 it yields 12 and 6, short 4 and 2 (A6).
- Dec 19 re-search (revision 2, draft): defer Saved filters, Usage insights, Team
  avatars, Bulk import and Email digests; 2 backend hours short, $200 internal
  cost (T1). No customer price until the provider sets one.

Sample assumptions not stated in the specs: year 2026, time zone
America/New_York, every day Dec 15-23 counts as a working day (as in the demo),
purchasable hours equal the requested hours per skill.

## Commands

```
npm install
npm run check
```

`check` runs `tsc --noEmit` and `node --test` (Node 22.18+ strips TypeScript
types natively, so tests need no build step).

## Custom UIs (SCRUM-87)

| Path | What it holds |
| --- | --- |
| `static/ui/` | Shared by both Custom UIs: design tokens (`tokens.css`), primitives (Button, Card, Stepper, SegmentedControl, Toggle, Notice, Money, Skeleton), formatting, and the data adapter |
| `static/ui/data/` | `SelaClient.invoke(op, input)` typed on `ApiContract` plus `ProposedContract`; `createBridgeClient` (@forge/bridge) and `createSampleClient` (in-memory Atlas + solver + consent) |
| `static/provider/` | Provider Custom UI (Vite + React 18), built to `static/provider/build` |
| `static/client/` | Client Custom UI for the JSM portal (SCRUM-85), built to `static/client/build`. Receives only `ClientRequestView` through `client.*` operations (`ClientPortal`) |

Sample data is used outside Forge or with `VITE_SELA_DATA=sample`; `?scenario=empty|denied|money-hidden|dates-hidden`
opens the other sample states. `ProposedContract` holds `provider.saveDraft` and `provider.confirmStaffing`, which
the provider flow needs and `src/shared/api.ts` does not define yet, plus `client.requestCancellation` (D5) and an
optional `version` on `client.acceptOption` / `client.counter`. The client portal adds the sample scenarios
`?scenario=two-options|waiting|expired|stale|accepted|confirmed|verified|denied`.

```
npm run dev:provider   # local dev server, sample data
npm run dev:client     # client portal dev server (port 5174), sample data
npm run build:ui       # static/provider/build and static/client/build
npm run check          # backend typecheck + tests, UI typecheck + Vitest
```
