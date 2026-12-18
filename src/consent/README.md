# Consent binding (SCRUM-88)

Forge-free implementation of F6, F13, N4, T4, T12, A3 and decision D5. It
operates on the shared `ProviderRequestView`; it never calls Jira or mutates
`baseline`.

## Operations

- `acceptOption(view, input)` records the client's `accept` against one
  revision, version, option and expected state. It moves SM02
  `Published -> Accepted`.
- `confirmOption(view, input)` records the provider's independent `confirm`
  against the same revision and option. It moves SM02 `Accepted -> Confirmed`
  and SM01 `Negotiating -> Agreed`.
- `counterOption` retires the published revision and returns the request to
  `Estimating`. `withdrawRequest` is allowed before acceptance and retires
  every open offer.
- `requestCancellation` implements D5 after acceptance: it records a
  `PendingReview` cancellation request and freezes execution. Withdrawal after
  acceptance returns `CANCELLATION_REQUIRED`.
- `assertConsentForExecution(view, input)` is the pre-write guard. It requires
  both decisions on the same revision/option, rechecks the immutable snapshot
  against current release membership, status, dependencies, remaining work,
  schedules, locks, capacity, price and terms, and returns the exact accepted
  `issueChanges`. It performs no writes.
- `findMaterialChanges` is a side-effect-free diff. `invalidateForMaterialChange`
  moves affected revisions to `Stale` and returns the request to `Estimating`
  while preserving the decision history.

The optional `ConsentLedger` is the in-process compare-and-swap boundary for
concurrent tabs. A caller reads a copy and passes `ledger.version` with the
decision; a stale tab gets `CONFLICT` before its choice is applied. Durable
storage must enforce the same rule atomically.

## Persistence

Store `consentAudit` with the provider view. It contains the immutable material
snapshots captured at each decision, cancellation requests, the decision log
(actor, role, revision, version, option, action, expected state, timestamp and
outcome), and material-change records. Consent records are append-only. Do not
rewrite an accepted revision or its options; publish a new revision and obtain
fresh consent instead.

`npm run check` runs `tsc --noEmit` and the Node test suite.