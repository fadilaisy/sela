// Sela scope-swap solver and cost-of-waiting forecast.
// Rules: SRS 04 (AD02 + SD03), PRD 03, F1-F5. Pure functions, no Forge or Jira imports.
// All money here is internal cost. The client price is set by the provider elsewhere (D4).

import type {
  DayResult,
  Exclusion,
  Forecast,
  Hours,
  Infeasibility,
  Plan,
  PlanCheck,
  Skill,
  SolverInput,
  Unknown,
  WorkItem,
} from './types.ts';

/** Pilot cap on exhaustive search (SRS 04, N2). */
export const MAX_ELIGIBLE = 12;
/** Up to three alternatives (F4). */
export const MAX_ALTERNATIVES = 3;

interface Candidate {
  item: WorkItem;
  /** Bit mask of candidates that depend directly on this one. */
  dependents: number;
}

interface Prepared {
  input: SolverInput;
  skills: Skill[];
  candidates: Candidate[];
  excluded: Exclusion[];
  unknowns: Unknown[];
  spare: Hours;
  moneyHidden: boolean;
  datesHidden: boolean;
  scoped: boolean;
  scopeRequired: boolean;
  dates: (string | null)[];
  recoverableByDay: Map<string, Hours>[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const zeros = (skills: Skill[]): Hours => Object.fromEntries(skills.map((s) => [s, 0]));

function assertHours(label: string, h: Partial<Hours> | undefined) {
  for (const [k, v] of Object.entries(h ?? {})) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      throw new TypeError(`${label}.${k} must be a finite number >= 0, got ${String(v)}`);
    }
  }
}

function validate(input: SolverInput) {
  if (!input.skills.length) throw new TypeError('skills must not be empty');
  if (input.calendar?.length && input.calendar[0] !== input.snapshotDate) {
    throw new RangeError('calendar must start at snapshotDate');
  }
  for (const s of input.skills) {
    if (typeof input.request.hours[s] !== 'number') {
      throw new TypeError(`request.hours.${s} is unknown; requested hours cannot default to zero`);
    }
  }
  assertHours('request.hours', input.request.hours);
  assertHours('spare', input.spare);
  const ids = new Set<string>();
  for (const it of input.items) {
    if (ids.has(it.id)) throw new TypeError(`duplicate item id ${it.id}`);
    ids.add(it.id);
    assertHours(`${it.id}.remaining`, it.remaining);
    assertHours(`${it.id}.dailyProgress`, it.dailyProgress);
    for (const day of it.schedule ?? []) assertHours(`${it.id}.schedule[${day.date}]`, day.hours);
    assertHours(`${it.id}.cancellationEffort`, it.cancellationEffort);
  }
  for (const [s, t] of Object.entries(input.purchase)) {
    assertHours(`purchase.${s}`, { rate: t?.rate ?? 0, maxHours: t?.maxHours ?? 0 });
  }
}

/** Items on a dependency cycle (Tarjan-free DFS: an item is cyclic if it can reach itself). */
function cyclicItems(byId: Map<string, WorkItem>): Set<string> {
  const out = new Set<string>();
  for (const start of byId.keys()) {
    const stack = [...(byId.get(start)!.dependsOn ?? [])];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (id === start) { out.add(start); break; }
      if (seen.has(id) || !byId.has(id)) continue;
      seen.add(id);
      stack.push(...(byId.get(id)!.dependsOn ?? []));
    }
  }
  return out;
}

/** All transitive prerequisites of the given roots. */
function prerequisitesOf(roots: string[], byId: Map<string, WorkItem>): Map<string, string> {
  // prerequisite id -> the retained root that needs it
  const out = new Map<string, string>();
  for (const root of roots) {
    const stack = [...(byId.get(root)?.dependsOn ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (out.has(id) || !byId.has(id)) continue;
      out.set(id, root);
      stack.push(...(byId.get(id)!.dependsOn ?? []));
    }
  }
  return out;
}

function prepare(input: SolverInput): Prepared {
  validate(input);
  const skills = input.skills;
  const byId = new Map(input.items.map((i) => [i.id, i]));
  const locks = new Set(input.locks ?? []);
  const excluded: Exclusion[] = [];
  const unknowns: Unknown[] = [];

  const spare = zeros(skills);
  for (const s of skills) {
    const v = input.spare[s];
    if (v === undefined) unknowns.push({ kind: 'spare', skill: s });
    else spare[s] = v;
  }
  const moneyHidden = skills.some((s) => input.purchase[s]?.rate === undefined);
  for (const s of skills) {
    if (input.purchase[s]?.rate === undefined) unknowns.push({ kind: 'rate', skill: s });
  }

  const cyclic = cyclicItems(byId);
  const firstPass: WorkItem[] = [];
  const retained: string[] = [];
  for (const it of input.items) {
    const missing = skills.filter((s) => it.remaining[s] === undefined);
    for (const s of missing) unknowns.push({ kind: 'estimate', skill: s, itemId: it.id });
    const unresolved = [...(it.unresolvedLinks ?? []), ...(it.dependsOn ?? []).filter((d) => !byId.has(d))];
    let reason: Exclusion | null = null;
    if (it.completed) reason = { id: it.id, reason: 'completed' };
    else if (it.locked || locks.has(it.id)) reason = { id: it.id, reason: 'locked' };
    else if (missing.length) reason = { id: it.id, reason: 'missing-estimate', detail: missing };
    else if (unresolved.length) reason = { id: it.id, reason: 'unresolved-dependency', detail: unresolved };
    else if (cyclic.has(it.id)) reason = { id: it.id, reason: 'circular-dependency' };
    else if (skills.every((s) => (it.remaining[s] ?? 0) === 0)) reason = { id: it.id, reason: 'no-remaining-work' };
    if (reason) {
      excluded.push(reason);
      if (!it.completed) retained.push(it.id);
    } else {
      firstPass.push(it);
    }
  }

  // Prerequisites of the request and of every item that must stay are never deferred (F2, A1).
  const reqDeps = new Map<string, WorkItem>([...byId, ['', { id: '', name: '', remaining: {}, dependsOn: input.request.dependsOn }]]);
  const keep = prerequisitesOf(['', ...retained], reqDeps);
  let eligible = firstPass.filter((it) => {
    const by = keep.get(it.id);
    if (by === undefined) return true;
    excluded.push({ id: it.id, reason: 'prerequisite-of-retained', detail: [by === '' ? input.request.id : by] });
    return false;
  });

  let scoped = false;
  let scopeRequired = false;
  if (input.scope) {
    const scope = new Set(input.scope);
    const outside = eligible.filter((it) => !scope.has(it.id));
    for (const it of outside) excluded.push({ id: it.id, reason: 'out-of-scope' });
    scoped = outside.length > 0;
    eligible = eligible.filter((it) => scope.has(it.id));
    if (scoped) {
      // Out-of-scope items stay in the release, so their prerequisites must stay too.
      const more = prerequisitesOf(outside.map((o) => o.id), byId);
      eligible = eligible.filter((it) => {
        if (!more.has(it.id)) return true;
        excluded.push({ id: it.id, reason: 'prerequisite-of-retained', detail: [more.get(it.id)!] });
        return false;
      });
    }
  }
  if (eligible.length > MAX_ELIGIBLE) scopeRequired = true;
  eligible.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const index = new Map(eligible.map((it, i) => [it.id, i]));
  const candidates: Candidate[] = eligible.map((item) => ({ item, dependents: 0 }));
  eligible.forEach((it, i) => {
    for (const d of it.dependsOn ?? []) {
      const j = index.get(d);
      if (j !== undefined) candidates[j].dependents |= 1 << i;
    }
  });

  const noCalendar = !input.calendar?.length;
  const noProgress = eligible.filter((it) =>
    skills.some((s) => (it.remaining[s] ?? 0) > 0 && it.schedule === undefined && it.dailyProgress?.[s] === undefined),
  );
  if (noCalendar) unknowns.push({ kind: 'schedule' });
  for (const it of noProgress) unknowns.push({ kind: 'schedule', itemId: it.id });
  const datesHidden = noCalendar || noProgress.length > 0;
  const dates = datesHidden ? [null] : input.calendar!;

  // A forecast for day D uses the start of that day: work planned on D is not yet consumed.
  const workingDates = new Set(input.calendar ?? []);
  const recoverableByDay = dates.map((date, dayIndex) => new Map(
    eligible.map((it) => [it.id, Object.fromEntries(skills.map((skill) => {
      const done = date === null ? 0 : it.schedule
        ? it.schedule.reduce((total, entry) =>
          entry.date < date && workingDates.has(entry.date) ? total + (entry.hours[skill] ?? 0) : total, 0)
        : (it.dailyProgress?.[skill] ?? 0) * dayIndex;
      const recoverable = Math.max(0, (it.remaining[skill] ?? 0) - done)
        - (it.cancellationEffort?.[skill] ?? 0);
      return [skill, recoverable];
    }))]),
  ));

  return { input, skills, candidates, excluded, unknowns, spare, moneyHidden, datesHidden, scoped,
    scopeRequired, dates, recoverableByDay };
}

function costOf(p: Prepared, shortfall: Hours): number | null {
  if (p.moneyHidden) return null;
  return sum(p.skills.map((s) => shortfall[s] * p.input.purchase[s]!.rate!));
}

/** Ranking key: cost, or shortfall hours when money is hidden. */
function rankKey(p: Prepared, plan: Plan): number {
  return p.moneyHidden ? sum(p.skills.map((s) => plan.shortfall[s])) : plan.addedCost!;
}

function evaluate(p: Prepared, deferred: WorkItem[], dayIndex: number, purchased?: Hours): Plan {
  const need = p.input.request.hours;
  const recovered = zeros(p.skills);
  const available = zeros(p.skills);
  const shortfall = zeros(p.skills);
  let surplus = 0;
  for (const s of p.skills) {
    recovered[s] = sum(deferred.map((it) => p.recoverableByDay[dayIndex].get(it.id)![s]));
    available[s] = p.spare[s] + recovered[s] + (purchased?.[s] ?? 0);
    shortfall[s] = Math.max(0, need[s] - available[s]);
    surplus += Math.max(0, available[s] - need[s]);
  }
  return {
    deferred: deferred.map((it) => it.id).sort(),
    recovered,
    available,
    shortfall,
    addedCost: costOf(p, shortfall),
    surplus,
  };
}

function purchasable(p: Prepared, plan: Plan): boolean {
  return p.skills.every((s) => {
    const max = p.input.purchase[s]?.maxHours;
    return max === undefined || plan.shortfall[s] <= max;
  });
}

function compare(p: Prepared, a: Plan, b: Plan): number {
  return (
    rankKey(p, a) - rankKey(p, b) ||
    a.deferred.length - b.deferred.length ||
    a.surplus - b.surplus ||
    (a.deferred.join(',') < b.deferred.join(',') ? -1 : a.deferred.join(',') > b.deferred.join(',') ? 1 : 0)
  );
}

function solveDay(p: Prepared, dayIndex: number): DayResult {
  const n = p.candidates.length;
  const feasible: Plan[] = [];
  const minShort = Object.fromEntries(p.skills.map((s) => [s, Infinity])) as Hours;
  let minimalFreePlanCount = 0;

  for (let mask = 0; mask < 1 << n; mask++) {
    let valid = true;
    const deferred: WorkItem[] = [];
    for (let i = 0; i < n && valid; i++) {
      if (!(mask & (1 << i))) continue;
      // Deferring an item requires deferring everything that depends on it.
      if ((p.candidates[i].dependents & ~mask) !== 0) valid = false;
      deferred.push(p.candidates[i].item);
    }
    if (!valid) continue;
    const plan = evaluate(p, deferred, dayIndex);
    for (const s of p.skills) minShort[s] = Math.min(minShort[s], plan.shortfall[s]);
    if (!purchasable(p, plan)) continue;
    feasible.push(plan);
    const free = p.skills.every((s) => plan.shortfall[s] === 0);
    if (free && deferred.every((d) => {
      const without = evaluate(p, deferred.filter((x) => x !== d), dayIndex);
      return p.skills.some((s) => without.shortfall[s] > 0);
    })) minimalFreePlanCount++;
  }

  feasible.sort((a, b) => compare(p, a, b));
  // Non-dominated by (cost, deferral count): sorted by cost, keep strictly fewer deferrals.
  const front: Plan[] = [];
  for (const plan of feasible) {
    if (!front.length || plan.deferred.length < front[front.length - 1].deferred.length) front.push(plan);
  }
  const picks = [front[0], front[Math.floor(front.length / 2)], front[front.length - 1]];
  const alternatives = picks.filter((x, i) => x && picks.indexOf(x) === i).slice(0, MAX_ALTERNATIVES);

  const result: DayResult = {
    date: p.dates[dayIndex] ?? null,
    dayIndex,
    feasible: feasible.length > 0,
    best: feasible[0] ?? null,
    alternatives,
    minimalFreePlanCount,
  };
  if (!feasible.length) result.infeasibility = explain(p, minShort);
  return result;
}

function explain(p: Prepared, shortfall: Hours): Infeasibility {
  const purchaseLimit = Object.fromEntries(p.skills.map((s) => [s, p.input.purchase[s]?.maxHours ?? null]));
  const parts = p.skills.filter((s) => shortfall[s] > 0).map((s) => `${shortfall[s]}h ${s}`);
  const spare = p.skills.map((s) => `${p.spare[s]}h ${s}`).join(', ');
  const limits = p.skills.map((s) => `${purchaseLimit[s] ?? 'unlimited'}h ${s}`).join(', ');
  return {
    shortfall,
    spare: { ...p.spare },
    purchaseLimit,
    message: `No valid swap. Best case still misses ${parts.join(' and ')} with ${spare} spare; purchasable: ${limits}.`,
  };
}

function emptyForecast(p: Prepared, budgetCap: number): Forecast {
  return {
    status: p.scopeRequired ? 'scope-required' : 'ok',
    currency: p.input.currency,
    budgetCap,
    moneyHidden: p.moneyHidden,
    datesHidden: p.datesHidden,
    capacityOnly: !p.input.staffingConfirmed,
    scoped: p.scoped,
    optimal: !p.scoped && !p.scopeRequired,
    complete: p.unknowns.length === 0,
    unknowns: p.unknowns,
    excluded: p.excluded,
    eligible: p.candidates.map((c) => c.item.id),
    days: [],
    lastFreeDay: null,
    lastAffordableDay: null,
    affordableIntervals: [],
    nextIncrease: null,
  };
}

export interface ForecastOptions {
  /** Decision day; must be in the calendar. Defaults to the snapshot date. */
  decisionDate?: string;
  /** Budget cap in internal cost. 0 gives the last free day. */
  budgetCap?: number;
}

/**
 * Minimum extra cost by decision day, last affordable day and next increase (F3, F4).
 * Each day is evaluated against the same snapshot; only planned progress changes.
 */
export function forecast(input: SolverInput, opts: ForecastOptions = {}): Forecast {
  const budgetCap = opts.budgetCap ?? 0;
  if (!Number.isFinite(budgetCap) || budgetCap < 0) throw new RangeError('budgetCap must be >= 0');
  const p = prepare(input);
  const out = emptyForecast(p, budgetCap);
  if (p.scopeRequired) return out;

  let start = 0;
  if (opts.decisionDate !== undefined && !p.datesHidden) {
    start = p.dates.indexOf(opts.decisionDate);
    if (start < 0) throw new RangeError(`decisionDate ${opts.decisionDate} is not a working day in the calendar`);
  }
  for (let d = start; d < p.dates.length; d++) out.days.push(solveDay(p, d));
  if (p.datesHidden) return out; // current snapshot only: no intervention dates

  const free = (r: DayResult) => r.best !== null && p.skills.every((s) => r.best!.shortfall[s] === 0);
  const affordable = (r: DayResult): boolean | null => {
    if (budgetCap === 0) return free(r);
    if (p.moneyHidden) return null;
    return r.best !== null && r.best.addedCost! <= budgetCap;
  };

  out.lastFreeDay = out.days.filter(free).at(-1)?.date ?? null;
  if (budgetCap === 0 || !p.moneyHidden) {
    let open: { from: string; to: string } | null = null;
    for (const r of out.days) {
      if (affordable(r)) {
        if (open) open.to = r.date!;
        else out.affordableIntervals.push((open = { from: r.date!, to: r.date! }));
      } else open = null;
    }
    out.lastAffordableDay = out.affordableIntervals.at(-1)?.to ?? null;
  }

  // Urgency comes from cost and feasibility only, never from plan counts (A2).
  const first = out.days[0];
  const base = first.best ? rankKey(p, first.best) : Infinity;
  const step = out.days.slice(1).find((r) => !r.best || rankKey(p, r.best) > base);
  if (step && Number.isFinite(base)) {
    out.nextIncrease = {
      date: step.date!,
      addedCost: step.best?.addedCost ?? null,
      shortfall: step.best?.shortfall ?? step.infeasibility?.shortfall ?? null,
      feasible: step.feasible,
    };
  }
  return out;
}

/** Search one decision day (F4). Same rules as forecast; useful for counters (F5). */
export function solve(input: SolverInput, date?: string): DayResult & Omit<Forecast, 'days'> {
  const f = forecast(input, { decisionDate: date });
  const { days, ...rest } = f;
  if (!days.length) {
    return { ...rest, date: null, dayIndex: -1, feasible: false, best: null, alternatives: [], minimalFreePlanCount: 0 };
  }
  return { ...rest, ...days[0] };
}

/**
 * Hold an offered plan fixed and recheck it on a later day (A6, SRS "Atlas").
 * Purchased hours from the original offer still count. Never substitutes a cheaper plan.
 */
export function checkPlan(
  input: SolverInput,
  plan: { deferred: string[]; purchased?: Partial<Hours> },
  date: string,
): PlanCheck {
  const p = prepare(input);
  if (p.datesHidden) throw new RangeError('cannot recheck a plan on a later day without a schedule');
  const dayIndex = p.dates.indexOf(date);
  if (dayIndex < 0) throw new RangeError(`date ${date} is not a working day in the calendar`);
  const byId = new Map(input.items.map((i) => [i.id, i]));
  const deferred = plan.deferred.map((id) => {
    const it = byId.get(id);
    if (!it) throw new RangeError(`deferred item ${id} is not in the snapshot`);
    return it;
  });
  const purchased = zeros(p.skills);
  for (const s of p.skills) purchased[s] = plan.purchased?.[s] ?? 0;
  const r = evaluate(p, deferred, dayIndex, purchased);
  return { date, available: r.available, gap: r.shortfall, valid: p.skills.every((s) => r.shortfall[s] === 0) };
}
