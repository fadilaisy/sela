// Builds the client view from the provider view by allowlist (F8, F10, T7, T10).
// Fields are copied one by one; nothing internal is spread or deleted.
import type {
  ClientDeliverable,
  ClientOffer,
  ClientOption,
  ClientRequestView,
  ClientStatus,
  ProviderRequestView,
} from './api.ts';
import type { Baseline, OfferRevision, RevisionState } from './types.ts';

const CLIENT_VISIBLE_REVISION_STATES: readonly RevisionState[] = ['Published', 'Accepted', 'Confirmed'];

function deliverable(baseline: Baseline, id: string): ClientDeliverable {
  const d = baseline.deliverables.find((x) => x.id === id);
  if (!d) throw new Error(`Unknown deliverable ${id}`);
  return { deliverableId: d.id, name: d.name };
}

function clientOffer(baseline: Baseline, rev: OfferRevision, showSampleStale: boolean): ClientOffer | null {
  // Only a previously published, current sample offer can remain as read-only context.
  if (!CLIENT_VISIBLE_REVISION_STATES.includes(rev.state) && !(showSampleStale && rev.state === 'Stale' && rev.publishedAt)) return null;
  const options: ClientOption[] = [];
  for (const o of rev.options) {
    // An option without a provider-set price is not approved for the client (D4, F8).
    if (o.customerPrice === null) continue;
    options.push({
      optionId: o.optionId,
      label: o.label,
      added: o.addedDeliverableIds.map((id) => deliverable(baseline, id)),
      deferred: o.deferredDeliverableIds.map((id) => ({
        ...deliverable(baseline, id),
        toReleaseName: baseline.laterRelease.name,
      })),
      customerPrice: { currency: o.customerPrice.currency, minor: o.customerPrice.minor },
      deliveryDate: o.deliveryDate,
      assumptions: [...o.assumptions],
    });
  }
  if (options.length === 0) return null;
  return {
    revisionId: rev.revisionId,
    version: rev.version,
    state: rev.state,
    currency: rev.currency,
    validUntil: rev.validUntil,
    options,
  };
}

function status(view: ProviderRequestView, offer: ClientOffer | null): ClientStatus {
  switch (view.request.state) {
    case 'Submitted':
    case 'Estimating':
      return 'Awaiting estimate';
    case 'Negotiating':
      return offer?.state === 'Accepted' ? 'Accepted' : offer ? 'Offer ready' : 'Awaiting estimate';
    case 'Agreed':
      // Neutral status until verification; last agreed terms stay visible (F14).
      return 'Pending resolution';
    case 'Resolved':
      return 'Verified';
    case 'Withdrawn':
      return 'Withdrawn';
  }
}

export function toClientView(view: ProviderRequestView): ClientRequestView {
  const { baseline, request } = view;
  const current = view.revisions.find((r) => r.revisionId === request.currentRevisionId) ?? null;
  const offer = current && request.state !== 'Withdrawn' ? clientOffer(baseline, current, request.mode === 'sample') : null;
  return {
    mode: request.mode,
    requestId: request.id,
    projectName: baseline.projectName,
    clientDisplayName: request.clientDisplayName,
    desiredOutcome: request.desiredOutcome,
    desiredDate: request.desiredDate,
    clientLocks: request.clientLocks.map((id) => deliverable(baseline, id)),
    requestState: request.state,
    status: status(view, offer),
    lastAgreed: {
      releaseName: baseline.sourceRelease.name,
      targetDate: baseline.targetDate,
      price: baseline.agreedPrice && { currency: baseline.agreedPrice.currency, minor: baseline.agreedPrice.minor },
      milestones: baseline.deliverables
        .filter((d) => d.releaseId === baseline.sourceRelease.id)
        .map((d) => ({
          deliverableId: d.id,
          name: d.name,
          releaseName: baseline.sourceRelease.name,
          status: d.status,
        })),
    },
    offer,
  };
}
