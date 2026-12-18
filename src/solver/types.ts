// Solver input and output types (SRS 04, PRD 03). Domain records live in src/shared/types.ts;
// src/solver/from-plan.ts maps a shared CapacityPlan to SolverInput.
import type { Skill } from '../shared/types.ts';
export type { Skill };

/** Known hours by skill. The shared `SkillHours` allows null (unknown); the solver input omits unknown skills instead. */

export type Hours = Record<Skill, number>;

export interface WorkItem {
  /** Stable Jira issue key. Used for the final tie-break. */
  id: string;
  name: string;
  /** Remaining hours by skill at the snapshot. A skill left out is an unknown estimate, never zero (N4). */
  remaining: Partial<Hours>;
  /** Planned hours completed per working day, by skill. Undefined means no schedule for this item. */
  dailyProgress?: Partial<Hours>;
  /** Dated consumption from the confirmed working calendar. Unlisted dates have no planned work. */
  schedule?: { date: string; hours: Partial<Hours> }[];
  /** Effort spent once if the item is deferred, by skill. Reduces recovered hours. */
  cancellationEffort?: Partial<Hours>;
  /** Issue keys this item needs (its prerequisites). */
  dependsOn?: string[];
  /** Links that could not be read (restricted or unknown). Blocks deferring this item (F2). */
  unresolvedLinks?: string[];
  locked?: boolean;
  completed?: boolean;
}

export interface PurchaseTerms {
  /** Internal marginal cost per extra hour. Undefined hides all money values (T6). */
  rate?: number;
  /** Most hours that can be bought in time. Undefined means no limit was given; 0 prohibits purchases. */
  maxHours?: number;
}

export interface SolverInput {
  /** ISO date of the snapshot (the first working day evaluated). */
  snapshotDate: string;
  /** Provider-confirmed working days, starting at snapshotDate. Undefined hides intervention dates (T6). */
  calendar?: string[];
  /** One currency per proposal. */
  currency: string;
  skills: Skill[];
  /** The requested work. Its prerequisites are always kept. */
  request: { id: string; hours: Hours; dependsOn?: string[] };
  /** Explicit spare hours by skill. A missing skill is reported as unknown and counted as 0. */
  spare: Partial<Hours>;
  purchase: Partial<Record<Skill, PurchaseTerms>>;
  items: WorkItem[];
  /** Extra locks (client or provider) on top of item.locked. */
  locks?: string[];
  /** Daily staffing evidence was confirmed. Without it results are labelled capacity-only. */
  staffingConfirmed?: boolean;
  /** Narrowed set of issue keys to search when more than MAX_ELIGIBLE are eligible. */
  scope?: string[];
}

export type ExclusionReason =
  | 'completed'
  | 'locked'
  | 'no-remaining-work'
  | 'missing-estimate'
  | 'unresolved-dependency'
  | 'circular-dependency'
  | 'prerequisite-of-retained'
  | 'out-of-scope';

export interface Exclusion {
  id: string;
  reason: ExclusionReason;
  /** Related issue keys, e.g. the retained dependent or the missing link. */
  detail?: string[];
}

export interface Unknown {
  kind: 'estimate' | 'spare' | 'rate' | 'schedule';
  skill?: Skill;
  itemId?: string;
}

/** One deferral subset evaluated on one day. All money is internal cost, never the client price. */
export interface Plan {
  /** Deferred issue keys, sorted. */
  deferred: string[];
  /** Net recoverable hours by skill (after cancellation effort). */
  recovered: Hours;
  /** Spare plus recovered hours by skill. */
  available: Hours;
  /** Hours to buy by skill. */
  shortfall: Hours;
  /** Internal added cost. Null when a rate is missing. */
  addedCost: number | null;
  /** Hours of capacity beyond the request, summed over skills. */
  surplus: number;
}

export interface Infeasibility {
  /** Smallest shortfall reachable per skill across all valid swaps. */
  shortfall: Hours;
  spare: Hours;
  /** Purchase limit per skill; null where none was given. */
  purchaseLimit: Record<Skill, number | null>;
  message: string;
}

export interface DayResult {
  /** Null when the schedule is missing: only the current snapshot is shown. */
  date: string | null;
  dayIndex: number;
  feasible: boolean;
  /** Lowest-cost feasible plan. */
  best: Plan | null;
  /** Up to three distinct non-dominated plans by added cost and number of deferrals. */
  alternatives: Plan[];
  infeasibility?: Infeasibility;
  /** Informational only. Never used to derive urgency (A2). */
  minimalFreePlanCount: number;
}

export interface CostStep {
  date: string;
  addedCost: number | null;
  shortfall: Hours | null;
  feasible: boolean;
}

export interface Forecast {
  status: 'ok' | 'scope-required';
  currency: string;
  budgetCap: number;
  moneyHidden: boolean;
  datesHidden: boolean;
  capacityOnly: boolean;
  /** Search ran on a narrowed set; never claim a global optimum. */
  scoped: boolean;
  optimal: boolean;
  /** False when any input is unknown. Do not publish a binding option until a provider verifies. */
  complete: boolean;
  unknowns: Unknown[];
  excluded: Exclusion[];
  eligible: string[];
  days: DayResult[];
  /** Latest evaluated day with a zero-cost valid plan. */
  lastFreeDay: string | null;
  /** Latest evaluated day with a valid plan at or below the cap. */
  lastAffordableDay: string | null;
  /** Every run of consecutive affordable days, in order. */
  affordableIntervals: { from: string; to: string }[];
  /** First later day whose minimum cost rises above the decision day's, or that becomes infeasible. */
  nextIncrease: CostStep | null;
}

export interface PlanCheck {
  date: string | null;
  available: Hours;
  /** Hours still missing by skill when the plan is held fixed. */
  gap: Hours;
  valid: boolean;
}
