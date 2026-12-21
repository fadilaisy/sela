import { solve } from '../solver/solver.ts';
import type { Plan, WorkItem } from '../solver/types.ts';
import { handleImportRelease, type ForgeContext, type HandlerDeps } from './handlers.ts';
import type { Denied, Failed } from './types.ts';

const SKILL = 'delivery';
const MAX_HOURS = 10_000;
const MAX_RATE = 1_000_000;

interface ForecastInputs {
  requestedHours: number;
  spareHours: number;
  extraHours: number;
  hourlyRate: number;
}

export type ReleaseForecastResult =
  | Denied | Failed
  | {
      state: 'forecast';
      mode: 'sample' | 'live';
      releaseName: string;
      observedAt: string;
      issueCount: number;
      notConsidered: number;
      options: Plan[];
      missingHours: number | null;
      scopeRequired: boolean;
    };

function within(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

/**
 * One-pool capacity snapshot, not a staffing or calendar promise. Jira only
 * provides total issue hours. Rates/spare/purchasable hours are provider inputs.
 * Always reimport under the acting user's permissions rather than trust browser
 * data or allow sample data to stand in for a failed live read.
 */
export async function handleForecastRelease(
  payload: unknown, context: ForgeContext, deps: HandlerDeps,
): Promise<ReleaseForecastResult> {
  const p = (payload ?? {}) as Partial<ForecastInputs>;
  const { requestedHours, spareHours, extraHours, hourlyRate } = p;
  if (!within(requestedHours, 0.01, MAX_HOURS) || !within(spareHours, 0, MAX_HOURS)
    || !within(extraHours, 0, MAX_HOURS) || !within(hourlyRate, 0, MAX_RATE)) {
    return { state: 'failed', httpStatus: null, message: 'Enter a positive request and valid nonnegative capacity and rate.' };
  }
  const imported = await handleImportRelease(payload, context, deps);
  if (imported.state !== 'imported') return imported;
  const release = imported.data;
  const items: WorkItem[] = release.issues.map((i) => ({
    id: i.issueKey,
    name: i.summary,
    remaining: i.estimate.remainingHours === null ? {} : { [SKILL]: i.estimate.remainingHours },
    // No safe deferral if Jira did not expose relationships or status.
    locked: !i.linksKnown || i.status.category === 'unknown',
    completed: i.status.category === 'done',
    dependsOn: i.dependsOn,
  }));
  const result = solve({
    currency: 'USD',
    snapshotDate: release.observedAt.slice(0, 10),
    skills: [SKILL],
    request: { id: 'new-work', hours: { [SKILL]: requestedHours } },
    spare: { [SKILL]: spareHours },
    purchase: { [SKILL]: { maxHours: extraHours, rate: hourlyRate } },
    items,
  });
  return {
    state: 'forecast',
    mode: release.mode,
    releaseName: release.release.name,
    observedAt: release.observedAt,
    issueCount: release.issues.length,
    notConsidered: result.excluded.filter((i) => i.reason !== 'completed' && i.reason !== 'no-remaining-work').length,
    options: result.alternatives,
    missingHours: result.infeasibility?.shortfall[SKILL] ?? null,
    scopeRequired: result.status === 'scope-required',
  };
}
