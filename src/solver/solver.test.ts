// Run: node --test src/solver/   (Node >= 22.18 strips TypeScript types natively)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan, forecast, MAX_ELIGIBLE, solve } from './solver.ts';
import { ATLAS_WORKING_DAYS as ATLAS_DATES, atlasProviderView, atlasRevision2Draft } from '../fixtures/atlas.ts';
import { toSolverInput } from './from-plan.ts';
import type { SolverInput, WorkItem } from './types.ts';

// Atlas comes from the shared fixture (src/fixtures/atlas.ts), fresh per call.
const atlas = (): SolverInput => {
  const v = atlasProviderView();
  return toSolverInput(v.capacityPlan!, v.baseline);
};
/** Issues the published Dec 18 offer (revision 1) moves to the later release (A6). */
const A6_DEFERRED = (() => {
  const v = atlasProviderView();
  return v.revisions[0].options[0].issueChanges
    .filter((c) => c.to.includes(v.baseline.laterRelease.id))
    .map((c) => c.issueKey)
    .sort();
})();

const item = (id: string, remaining: Record<string, number>, dailyProgress?: Record<string, number>, extra: Partial<WorkItem> = {}): WorkItem =>
  ({ id, name: id, remaining, dailyProgress: dailyProgress ?? Object.fromEntries(Object.keys(remaining).map((k) => [k, 0])), ...extra });

const oneSkill = (items: WorkItem[], need: number, extra: Partial<SolverInput> = {}): SolverInput => ({
  snapshotDate: '2026-01-05',
  calendar: ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08'],
  currency: 'USD',
  skills: ['backend'],
  request: { id: 'X-1', hours: { backend: need } },
  spare: { backend: 0 },
  purchase: { backend: { rate: 50 } },
  items,
  ...extra,
});

// ---- SCRUM-83 / F3 ----

test('T1: Atlas from Dec 15 is free through Dec 18 and costs $200 on Dec 19', () => {
  const f = forecast(atlas(), { budgetCap: 0 });
  const cost = Object.fromEntries(f.days.map((d) => [d.date, d.best?.addedCost]));
  assert.equal(cost['2026-12-18'], 0);
  assert.equal(cost['2026-12-19'], 200);
  assert.equal(f.lastFreeDay, '2026-12-18');
  assert.equal(f.lastAffordableDay, '2026-12-18');
  assert.deepEqual(f.affordableIntervals, [{ from: '2026-12-15', to: '2026-12-18' }]);
  assert.deepEqual(f.nextIncrease, { date: '2026-12-19', addedCost: 200, shortfall: { backend: 2, frontend: 0 }, feasible: true });
  assert.equal(f.capacityOnly, true, 'no staffing evidence in the sample');
  assert.equal(f.optimal, true);
  assert.equal(f.complete, true);
  assert.deepEqual(f.excluded, [{ id: 'AT-207', reason: 'locked' }]);
});

test('T1: re-optimizing on Dec 19 leaves 2 backend hours at $200, with a different scope', () => {
  const d18 = solve(atlas(), '2026-12-18');
  const d19 = solve(atlas(), '2026-12-19');
  assert.deepEqual(d18.best!.deferred, A6_DEFERRED);
  assert.equal(d18.best!.addedCost, 0);
  assert.equal(d19.best!.addedCost, 200);
  assert.deepEqual(d19.best!.shortfall, { backend: 2, frontend: 0 });
  assert.notDeepEqual(d19.best!.deferred, d18.best!.deferred);
});

test('A6: holding the Dec 18 plan fixed leaves a 4h backend and 2h frontend gap on Dec 19', () => {
  const first = solve(atlas(), '2026-12-18').best!;
  const on18 = checkPlan(atlas(), { deferred: first.deferred }, '2026-12-18');
  assert.deepEqual(on18.available, { backend: 16, frontend: 9 });
  assert.equal(on18.valid, true);
  const on19 = checkPlan(atlas(), { deferred: first.deferred }, '2026-12-19');
  assert.deepEqual(on19.available, { backend: 12, frontend: 6 });
  assert.deepEqual(on19.gap, { backend: 4, frontend: 2 });
  assert.equal(on19.valid, false, 'block the unchanged offer');
});

test('Budget cap: $200 keeps Dec 19 affordable, Dec 20 costs more', () => {
  const f = forecast(atlas(), { budgetCap: 200 });
  assert.equal(f.lastAffordableDay, '2026-12-19');
  assert.equal(f.days.find((d) => d.date === '2026-12-20')!.best!.addedCost, 900);
});

test('Decision day later in the calendar: forecast starts there', () => {
  const f = forecast(atlas(), { decisionDate: '2026-12-18' });
  assert.equal(f.days[0].date, '2026-12-18');
  assert.equal(f.nextIncrease!.date, '2026-12-19');
  assert.throws(() => forecast(atlas(), { decisionDate: '2026-12-25' }), RangeError);
});

test('T2: daily progress x0.75 and x1.25 with fractional hours give last free days Dec 19 and Dec 17', () => {
  const scaled = (k: number) => {
    const input = atlas();
    for (const it of input.items) {
      // T2 changes Atlas's uniform work rate, then rebuilds the calendar.
      // Scaling the already-truncated final row would leave work unscheduled.
      const baseRate = it.schedule?.[0]?.hours ?? {};
      it.schedule = ATLAS_DATES.map((date, dayIndex) => ({
        date,
        hours: Object.fromEntries(input.skills.map((skill) => {
          const rate = (baseRate[skill] ?? 0) * k;
          return [skill, Math.max(0, Math.min(rate, (it.remaining[skill] ?? 0) - rate * dayIndex))];
        })),
      }));
    }
    return input;
  };
  const slow = forecast(scaled(0.75));
  const fast = forecast(scaled(1.25));
  assert.equal(slow.days.length, ATLAS_DATES.length, 'full horizon');
  assert.equal(slow.lastFreeDay, '2026-12-19');
  assert.equal(fast.lastFreeDay, '2026-12-17');
  // Fractional shortfall kept: Dec 20 at x0.75 recovers 13.5h backend + 2h spare.
  assert.equal(slow.days.find((d) => d.date === '2026-12-20')!.best!.shortfall.backend, 0.5);
});

test('T6: a missing rate hides money but keeps the date; a missing schedule then hides the date', () => {
  const noRate = atlas();
  delete noRate.purchase.backend!.rate;
  const f = forecast(noRate);
  assert.equal(f.moneyHidden, true);
  assert.ok(f.days.every((d) => d.best === null || d.best.addedCost === null));
  assert.equal(f.lastFreeDay, '2026-12-18');
  assert.equal(f.nextIncrease!.addedCost, null);
  assert.deepEqual(f.nextIncrease!.shortfall, { backend: 2, frontend: 0 });
  assert.equal(forecast(noRate, { budgetCap: 300 }).lastAffordableDay, null, 'cannot compare money to a cap');
  assert.ok(f.unknowns.some((u) => u.kind === 'rate' && u.skill === 'backend'));

  const noSchedule = structuredClone(noRate);
  delete noSchedule.calendar;
  const g = forecast(noSchedule);
  assert.equal(g.datesHidden, true);
  assert.equal(g.lastFreeDay, null);
  assert.equal(g.lastAffordableDay, null);
  assert.equal(g.nextIncrease, null);
  assert.equal(g.days.length, 1, 'current snapshot only');
  assert.equal(g.days[0].date, null);
  assert.deepEqual(g.days[0].best!.shortfall, { backend: 0, frontend: 0 }, 'hours comparison kept');
});

test('Missing per-item schedule also hides dates instead of assuming no progress', () => {
  const input = atlas();
  delete input.items[0].schedule;
  const f = forecast(input);
  assert.equal(f.datesHidden, true);
  assert.equal(f.lastFreeDay, null);
  assert.ok(f.unknowns.some((u) => u.kind === 'schedule' && u.itemId === 'AT-201'));
});

test('A2: a rising count of minimal free swaps never creates urgency', () => {
  const input = oneSkill(
    [item('A', { backend: 4 }), item('B', { backend: 8 }, { backend: 2 }), item('C', { backend: 2 }), item('D', { backend: 2 })],
    4,
  );
  const f = forecast(input);
  const counts = f.days.map((d) => d.minimalFreePlanCount);
  assert.ok(counts.at(-1)! > counts[0], `count rises: ${counts.join(',')}`);
  assert.ok(f.days.every((d) => d.best!.addedCost === 0));
  assert.equal(f.nextIncrease, null);
});

// ---- SCRUM-84 / F1, F2, F4, F5 ----

test('F4: up to three distinct non-dominated alternatives by cost and deferral count', () => {
  for (const date of ATLAS_DATES) {
    const r = solve(atlas(), date);
    assert.ok(r.alternatives.length >= 1 && r.alternatives.length <= 3);
    for (let i = 1; i < r.alternatives.length; i++) {
      const [a, b] = [r.alternatives[i - 1], r.alternatives[i]];
      assert.ok(b.addedCost! > a.addedCost!, 'cost rises');
      assert.ok(b.deferred.length < a.deferred.length, 'fewer deferrals');
    }
    assert.ok(r.alternatives.every((p) => !p.deferred.includes('AT-207')), 'locked item never moves');
  }
  const d18 = solve(atlas(), '2026-12-18');
  assert.equal(d18.alternatives.length, 3);
  assert.deepEqual(d18.alternatives.at(-1)!.deferred, [], 'keep-all option');
  assert.equal(d18.alternatives.at(-1)!.addedCost, (16 - 2 + 8 - 2) * 100);
  // F4 detail: capacity recovered by specialty and remaining deficit
  assert.deepEqual(d18.best!.recovered, { backend: 14, frontend: 7 });
  assert.deepEqual(d18.best!.shortfall, { backend: 0, frontend: 0 });
});

test('Tie-break: least surplus, then stable issue id', () => {
  // A and B each cover the request exactly; C overshoots. Same cost and count.
  const input = oneSkill([item('B', { backend: 4 }), item('A', { backend: 4 }), item('C', { backend: 6 })], 4);
  const r = solve(input);
  assert.deepEqual(r.best!.deferred, ['A']);
});

test('T3: lock every optional item and prohibit purchases: 14h backend, 6h frontend missing, no valid swap', () => {
  const input = atlas();
  input.locks = input.items.map((i) => i.id);
  input.purchase = { backend: { rate: 100, maxHours: 0 }, frontend: { rate: 100, maxHours: 0 } };
  const r = solve(input);
  assert.equal(r.feasible, false);
  assert.equal(r.best, null);
  assert.deepEqual(r.alternatives, []);
  assert.deepEqual(r.infeasibility!.shortfall, { backend: 14, frontend: 6 });
  assert.deepEqual(r.infeasibility!.spare, { backend: 2, frontend: 2 });
  assert.match(r.infeasibility!.message, /14h backend and 6h frontend/);
  assert.equal(r.excluded.length, 7);
  const f = forecast(input);
  assert.equal(f.lastFreeDay, null);
  assert.deepEqual(f.affordableIntervals, []);
});

test('Locking every item with purchases allowed still shows the 14h/6h gap as bought hours', () => {
  const input = atlas();
  input.locks = input.items.map((i) => i.id);
  const r = solve(input);
  assert.deepEqual(r.best!.shortfall, { backend: 14, frontend: 6 });
  assert.equal(r.best!.addedCost, 2000);
});

test('A purchase limit below the shortfall makes that plan infeasible', () => {
  const input = atlas();
  input.purchase.backend!.maxHours = 1;
  const r = solve(input, '2026-12-19');
  assert.equal(r.feasible, false, 'Dec 19 needs at least 2 backend hours bought');
  assert.deepEqual(r.infeasibility!.shortfall, { backend: 2, frontend: 0 });
  assert.equal(r.infeasibility!.purchaseLimit.backend, 1);
  const f = forecast(input);
  assert.deepEqual(f.nextIncrease, { date: '2026-12-19', addedCost: null, shortfall: { backend: 2, frontend: 0 }, feasible: false });
});

test('A1: a retained item depending on wishlist blocks the wishlist swap even when it covers every hour', () => {
  const wish = item('W', { backend: 16 });
  const free = solve(oneSkill([wish, item('R', { backend: 1 })], 16));
  assert.deepEqual(free.best!.deferred, ['W'], 'without the dependency the swap is free');

  const locked = solve(oneSkill([wish, item('R', { backend: 1 }, undefined, { dependsOn: ['W'], locked: true })], 16));
  assert.ok(!locked.alternatives.some((p) => p.deferred.includes('W')));
  assert.equal(locked.best!.addedCost, 16 * 50);
  assert.deepEqual(locked.excluded.find((e) => e.id === 'W'), { id: 'W', reason: 'prerequisite-of-retained', detail: ['R'] });

  const open = forecast(oneSkill([wish, item('R', { backend: 1 }, undefined, { dependsOn: ['W'] })], 16));
  for (const d of open.days) {
    for (const p of d.alternatives) {
      if (p.deferred.includes('W')) assert.ok(p.deferred.includes('R'), 'W moves only with its dependent');
    }
  }
});

test('F2: prerequisites of the requested item stay', () => {
  const input = oneSkill([item('P', { backend: 16 })], 16);
  input.request.dependsOn = ['P'];
  const r = solve(input);
  assert.deepEqual(r.best!.deferred, []);
  assert.deepEqual(r.excluded, [{ id: 'P', reason: 'prerequisite-of-retained', detail: ['X-1'] }]);
});

test('F2: circular and unresolved dependencies are excluded and disclosed', () => {
  const r = solve(oneSkill([
    item('X', { backend: 8 }, undefined, { dependsOn: ['Y'] }),
    item('Y', { backend: 8 }, undefined, { dependsOn: ['X'] }),
    item('U', { backend: 8 }, undefined, { dependsOn: ['GONE-1'] }),
    item('V', { backend: 8 }, undefined, { unresolvedLinks: ['SECRET-9'] }),
  ], 8));
  assert.deepEqual(r.eligible, []);
  assert.deepEqual(r.excluded.map((e) => [e.id, e.reason]).sort(), [
    ['U', 'unresolved-dependency'], ['V', 'unresolved-dependency'], ['X', 'circular-dependency'], ['Y', 'circular-dependency'],
  ]);
  assert.equal(r.best!.addedCost, 8 * 50);
});

test('F1/N4: a missing estimate never becomes zero or adds capacity', () => {
  const input = atlas();
  delete input.items[1].remaining.frontend; // Usage insights frontend unknown
  const r = solve(input, '2026-12-18');
  assert.equal(r.complete, false);
  assert.ok(r.unknowns.some((u) => u.kind === 'estimate' && u.itemId === 'AT-202' && u.skill === 'frontend'));
  assert.ok(r.excluded.some((e) => e.id === 'AT-202' && e.reason === 'missing-estimate'));
  assert.ok(r.alternatives.every((p) => !p.deferred.includes('AT-202')));
  assert.throws(() => solve({ ...atlas(), request: { id: 'AT-208', hours: { backend: 16 } } }), TypeError);
});

test('Missing spare is reported as unknown and counted as zero', () => {
  const input = atlas();
  delete input.spare.frontend;
  const r = solve(input);
  assert.equal(r.complete, false);
  assert.equal(r.best!.available.frontend - r.best!.recovered.frontend, 0);
});

test('Cancellation effort is subtracted once and can consume capacity', () => {
  const r = solve(oneSkill([item('A', { backend: 6 }, undefined, { cancellationEffort: { backend: 2 } })], 6));
  assert.deepEqual(r.best!.recovered, { backend: 4 });
  assert.equal(r.best!.addedCost, 100);
  const costly = solve(oneSkill([item('Z', { backend: 1 }, undefined, { cancellationEffort: { backend: 3 } })], 4));
  assert.deepEqual(costly.best!.deferred, [], 'deferring Z costs more than it recovers');
});

test('Completed and zero-remaining items are not deferral candidates', () => {
  const r = solve(oneSkill([item('D', { backend: 5 }, undefined, { completed: true }), item('E', { backend: 0 })], 2));
  assert.deepEqual(r.eligible, []);
  assert.deepEqual(r.excluded.map((e) => e.reason), ['completed', 'no-remaining-work']);
});

test('Above 12 eligible items a narrower scope is required; scoped results never claim optimality', () => {
  const many = Array.from({ length: MAX_ELIGIBLE + 1 }, (_, i) => item(`M-${String(i).padStart(2, '0')}`, { backend: 1 }));
  const f = forecast(oneSkill(many, 3));
  assert.equal(f.status, 'scope-required');
  assert.equal(f.optimal, false);
  assert.deepEqual(f.days, []);

  const scoped = forecast(oneSkill(many, 3, { scope: many.slice(0, MAX_ELIGIBLE).map((m) => m.id) }));
  assert.equal(scoped.status, 'ok');
  assert.equal(scoped.scoped, true);
  assert.equal(scoped.optimal, false);
  assert.ok(scoped.excluded.some((e) => e.id === 'M-12' && e.reason === 'out-of-scope'));
});

test('T8: a different release with new ids, three skills and dependencies keeps protected work', () => {
  const input: SolverInput = {
    snapshotDate: '2027-02-01',
    calendar: ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05'],
    currency: 'EUR',
    skills: ['api', 'ui', 'qa'],
    request: { id: 'BR-50', hours: { api: 10, ui: 6, qa: 4 } },
    spare: { api: 1, ui: 0, qa: 1 },
    purchase: { api: { rate: 80 }, ui: { rate: 70 }, qa: { rate: 40, maxHours: 2 } },
    items: [
      item('BR-10', { api: 6, ui: 2, qa: 1 }, { api: 1, ui: 0.5, qa: 0 }),
      item('BR-11', { api: 4, ui: 4, qa: 2 }, { api: 1, ui: 1, qa: 0.5 }),
      item('BR-12', { api: 3, ui: 0, qa: 1 }, { api: 0.5, ui: 0, qa: 0 }, { locked: true, dependsOn: ['BR-13'] }),
      item('BR-13', { api: 5, ui: 1, qa: 1 }, { api: 1, ui: 0, qa: 0 }),
      item('BR-14', { api: 2, ui: 3, qa: 2 }, { api: 0, ui: 1, qa: 1 }, { dependsOn: ['BR-10'] }),
    ],
  };
  const f = forecast(input);
  assert.deepEqual(f.eligible, ['BR-10', 'BR-11', 'BR-14']);
  for (const d of f.days) {
    for (const p of d.alternatives) {
      assert.ok(!p.deferred.includes('BR-12') && !p.deferred.includes('BR-13'), 'protected item and its prerequisite stay');
      if (p.deferred.includes('BR-10')) assert.ok(p.deferred.includes('BR-14'));
      assert.ok(p.shortfall.qa <= 2, 'qa purchase limit respected');
    }
  }
  assert.ok(f.days[0].best !== null);
  assert.notEqual(f.lastFreeDay, '2026-12-18', 'no Atlas data leaks in');
});

test('Validation rejects negative or non-numeric hours at the boundary', () => {
  const bad = atlas();
  bad.items[0].remaining.backend = -1;
  assert.throws(() => solve(bad), TypeError);
  const dup = atlas();
  dup.items.push({ ...dup.items[0] });
  assert.throws(() => solve(dup), TypeError);
});

test('Same inputs give the same result (rewind restores the result)', () => {
  assert.deepEqual(forecast(atlas(), { budgetCap: 200 }), forecast(atlas(), { budgetCap: 200 }));
});

test('N2: 12 eligible items, 20 runs, each under two seconds', () => {
  const twelve = Array.from({ length: 12 }, (_, i) =>
    item(`N-${String(i).padStart(2, '0')}`, { backend: 1 + (i % 5), frontend: 1 + (i % 3) }, { backend: 0.5, frontend: 0.25 }));
  const input: SolverInput = { ...atlas(), items: twelve };
  for (let run = 0; run < 20; run++) {
    const t = performance.now();
    const f = forecast(input);
    const ms = performance.now() - t;
    assert.equal(f.eligible.length, 12);
    assert.ok(ms < 2000, `run ${run} took ${ms.toFixed(0)}ms`);
  }
});

test('Shared fixture offers match the solver: Dec 18 revision 1 and Dec 19 draft revision 2', () => {
  const opt1 = atlasProviderView().revisions[0].options[0];
  const d18 = solve(atlas(), '2026-12-18').best!;
  assert.deepEqual(d18.recovered, opt1.recoveredHours);
  assert.deepEqual(d18.shortfall, opt1.remainingDeficit);
  assert.equal(d18.addedCost! * 100, opt1.addedCost!.minor);

  const opt2 = atlasRevision2Draft().options[0];
  const d19 = solve(atlas(), '2026-12-19').best!;
  assert.deepEqual(d19.deferred, opt2.issueChanges.filter((c) => c.to.length && c.from.length).map((c) => c.issueKey).sort());
  assert.deepEqual(d19.recovered, opt2.recoveredHours);
  assert.deepEqual(d19.shortfall, opt2.remainingDeficit);
  assert.equal(d19.addedCost! * 100, opt2.addedCost!.minor);
});


test('F3: an uneven calendar counts work only after its scheduled day', () => {
  const v = atlasProviderView();
  const p = v.capacityPlan!;
  p.workingDays = ['2026-12-15', '2026-12-16', '2026-12-17'];
  p.providerLocks = [];
  p.requested.hours = { backend: 6, frontend: 0 };
  p.spareHours = { backend: 0, frontend: 0 };
  p.issues = [{
    issueKey: 'AT-201',
    remainingHours: { backend: 6, frontend: 0 },
    schedule: [{ date: '2026-12-16', hours: { backend: 6, frontend: 0 } }],
    cancellationHours: { backend: 0, frontend: 0 },
  }];
  const result = forecast(toSolverInput(p, v.baseline), { budgetCap: 0 });
  assert.equal(result.days[1].best?.addedCost, 0);
  assert.equal(result.lastFreeDay, '2026-12-16');
  assert.equal(result.nextIncrease?.date, '2026-12-17');
});
