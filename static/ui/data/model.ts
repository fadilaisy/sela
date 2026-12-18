// Pure helpers that turn the shared provider view into solver input and back.
// Used by the provider UI (what-if) and by the sample adapter (server stand-in),
// so both price the same plan the same way.
import type { ProviderRequestView } from '../../../src/shared/api.ts';
import type { CapacityPlan, Deliverable, Money, OfferRevision } from '../../../src/shared/types.ts';
import { toSolverInput } from '../../../src/solver/from-plan.ts';
import type { SolverInput } from '../../../src/solver/types.ts';

/** Why an issue is locked by the client: from the request itself or from a counter. */
export type ClientLockSource = 'request' | 'counter';

export function deliverableForIssue(view: ProviderRequestView, issueKey: string): Deliverable | undefined {
  return view.baseline.deliverables.find((d) => d.issueKeys.includes(issueKey));
}

export function issueName(view: ProviderRequestView, issueKey: string): string {
  return (
    deliverableForIssue(view, issueKey)?.name ??
    view.baseline.issues.find((i) => i.issueKey === issueKey)?.summary ??
    issueKey
  );
}

/** Latest counter preferences the client sent on this request, if any. */
export function latestCounter(view: ProviderRequestView) {
  return view.consents.filter((c) => c.requestId === view.request.id && c.action === 'counter' && c.counter).at(-1) ?? null;
}

/** Issues the client asked to keep (F5): request locks plus the latest counter's locks. */
export function clientLockedIssues(view: ProviderRequestView): Map<string, ClientLockSource> {
  const out = new Map<string, ClientLockSource>();
  const add = (deliverableIds: string[], source: ClientLockSource) => {
    for (const id of deliverableIds) {
      const d = view.baseline.deliverables.find((x) => x.id === id);
      for (const key of d?.issueKeys ?? []) if (!out.has(key)) out.set(key, source);
    }
  };
  add(view.request.clientLocks, 'request');
  add(latestCounter(view)?.counter?.addLocks ?? [], 'counter');
  return out;
}

/** Solver input for one what-if run: the plan with the provider's locks, plus client locks. */
export function solverInputFor(
  view: ProviderRequestView,
  providerLocks: string[],
  plan: CapacityPlan | null = view.capacityPlan,
): SolverInput {
  if (!plan) throw new Error('No capacity plan');
  const input = toSolverInput({ ...plan, providerLocks: [...providerLocks] }, view.baseline);
  const locks = new Set([...(input.locks ?? []), ...clientLockedIssues(view).keys()]);
  return { ...input, locks: [...locks].sort() };
}

/** Internal cost in major units (solver) to Money in minor units; null stays null. */
export function moneyFromMajor(amount: number | null, currency: string): Money | null {
  return amount === null ? null : { currency, minor: Math.round(amount * 100) };
}

export function budgetCapMajor(plan: CapacityPlan | null): number {
  return plan?.budgetCap ? plan.budgetCap.minor / 100 : 0;
}

export function currentRevision(view: ProviderRequestView): OfferRevision | null {
  return view.revisions.find((r) => r.revisionId === view.request.currentRevisionId) ?? null;
}

export function draftRevision(view: ProviderRequestView): OfferRevision | null {
  return view.revisions.filter((r) => r.state === 'Draft').at(-1) ?? null;
}

/** Issue keys an option moves to the later release. */
export function deferredIssues(view: ProviderRequestView, option: OfferRevision['options'][number]): string[] {
  return option.issueChanges
    .filter((c) => c.to.includes(view.baseline.laterRelease.id))
    .map((c) => c.issueKey)
    .sort();
}
