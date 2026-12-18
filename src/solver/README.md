# Sela solver (SCRUM-83, SCRUM-84)

Pure TypeScript. No Forge, Jira or network imports. Ported and generalized from the
`solve()` / `check()` functions in `Sela-Combined.html`, following SRS 04 and PRD 03.

| Export | Purpose | Spec |
| --- | --- | --- |
| `forecast(input, { decisionDate?, budgetCap? })` | Minimum added cost per working day, last free day, last affordable day, affordable intervals, next increase | F3, T1, T2, T6, A2 |
| `solve(input, date?)` | Deferral search for one day: up to three non-dominated alternatives, or an infeasibility explanation | F1, F2, F4, F5, T3, T8, A1 |
| `checkPlan(input, plan, date)` | Hold an offered plan fixed and report its gap on a later day | A6 |

Rules implemented:

- Every day is evaluated against the same snapshot. Recoverable hours per deferred item and skill are
  `max(0, remaining - plannedHoursBeforeDecisionDay) - cancellationEffort`.
- Shortfall per skill is `max(0, requested - spare - recovered)`. Added cost is shortfall times that skill's rate.
  A shortfall above `purchase[skill].maxHours` makes the plan infeasible.
- Locked, completed, zero-remaining, missing-estimate, unresolved-link and cyclic items are excluded and
  disclosed. Prerequisites of retained work and of the request are excluded too. Deferring an item requires
  deferring everything that depends on it.
- At most 12 eligible items are searched exhaustively. Above that, `status: 'scope-required'`; with `scope`,
  results are labelled `scoped` and `optimal: false`.
- Ranking: added cost (shortfall hours when money is hidden), then deferral count, then least surplus, then
  issue id. Alternatives are the cheapest, middle and fewest-deferral points of the non-dominated front.
- A missing rate sets `moneyHidden` and every `addedCost` to `null`. A missing calendar or item schedule sets
  `datesHidden`, evaluates the snapshot only and returns no dates.
- `nextIncrease` comes from cost and feasibility only. `minimalFreePlanCount` is informational.
- Without `staffingConfirmed` the result is labelled `capacityOnly`.
- All money is internal cost. The client price is set by the provider elsewhere.

Input from the shared contract: `toSolverInput(capacityPlan, baseline)` in `from-plan.ts` maps the CD01
`CapacityPlan` and `Baseline` (`src/shared/types.ts`) to `SolverInput`. Null hours, rates, purchase limits,
calendar or schedule are left out, so they stay unknown. Money in minor units becomes major units (2-decimal
currencies). The solver counts only work scheduled on confirmed working days before the decision date.
The tests use the shared Atlas fixture (`src/fixtures/atlas.ts`) and check that its Dec 18 and Dec 19 offers
match the solver.

Run the tests with the rest of the project: `npm run check` (`tsc --noEmit` plus `node --test`).
