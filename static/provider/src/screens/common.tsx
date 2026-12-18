// Small view helpers shared by the provider screens.
import type { ProviderRequestView } from '../../../../src/shared/api.ts';
import type { RequestState, RevisionState } from '../../../../src/shared/types.ts';
import { clientLockedIssues, issueName } from '../../../ui/data/model.ts';
import { formatShortDate, hoursText, listText } from '../../../ui/format.ts';

export function requestedName(view: ProviderRequestView): string {
  const key = view.capacityPlan?.requested.issueKey;
  if (key) return issueName(view, key);
  return view.baseline.deliverables.find((d) => d.releaseId === null)?.name ?? 'Change';
}

export function breadcrumb(view: ProviderRequestView, last?: string): string {
  return `Sela · ${view.baseline.projectName} / ${last ?? view.baseline.sourceRelease.name}`;
}

/** "Maya wants it by Dec 23 and needs Payment audit to stay" */
export function requestSummary(view: ProviderRequestView): string {
  const r = view.request;
  const locked = [...clientLockedIssues(view).keys()].map((k) => issueName(view, k));
  const by = r.desiredDate ? ` by ${formatShortDate(r.desiredDate)}` : '';
  const keep = locked.length ? ` and needs ${listText(locked)} to stay` : '';
  return `${r.clientDisplayName} wants it${by}${keep}`;
}

export function requestHours(view: ProviderRequestView): string | null {
  const plan = view.capacityPlan;
  return plan ? hoursText(plan.requested.hours, plan.skills) : null;
}

export function RequestStatePill({ state }: { state: RequestState }) {
  const tone = state === 'Resolved' ? ' sela-pill--success' : '';
  return <span className={`sela-pill${tone}`}>{state}</span>;
}

const REVISION_TEXT: Record<RevisionState, string> = {
  Draft: 'Draft',
  Published: 'Waiting for client',
  Accepted: 'Accepted',
  Countered: 'Countered',
  Withdrawn: 'Replaced',
  Expired: 'Expired',
  Confirmed: 'Confirmed',
  Stale: 'Out of date',
};

export function revisionStateText(state: RevisionState, supersededBy: string | null): string {
  if (supersededBy && state !== 'Countered') return 'Replaced';
  return REVISION_TEXT[state];
}

export function ErrorNotice({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="sela-notice sela-notice--warning">
      <div className="sela-notice__body">
        <span className="sela-notice__title">That didn't go through</span>
        <span>{message}</span>
      </div>
      <button type="button" className="sela-btn sela-btn--quiet" onClick={onDismiss}>Dismiss</button>
    </div>
  );
}
