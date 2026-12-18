// Client decisions (F6, F13, T12, D5). Each action checks its own guard before it
// calls the resolver, so a stale, expired or unconsented decision is refused in
// code even if a disabled button were bypassed. The server checks again.
// None of these operations writes to Jira: the client only records consent.
import type { ClientOffer, ClientOption, ClientRequestView } from '../../../src/shared/api.ts';
import type { CounterPreferences, IsoDate, IsoDateTime } from '../../../src/shared/types.ts';
import type { ClientPortal } from '../../ui/data/contract.ts';
import { formatShortDate } from '../../ui/format.ts';

export type BlockKind = 'none' | 'stale' | 'expired' | 'answered' | 'closed';

export interface Block {
  kind: BlockKind;
  message: string;
}

/** Calendar date of a quote expiry, in the zone it was written in ("2026-12-20T23:59:59-05:00" -> Dec 20). */
export function expiryDate(validUntil: IsoDateTime): IsoDate {
  return validUntil.slice(0, 10);
}

export function isExpired(offer: ClientOffer, now: IsoDateTime): boolean {
  return offer.validUntil !== null && Date.parse(now) >= Date.parse(offer.validUntil);
}

/**
 * Why the client cannot accept or counter this offer right now, or null when it can.
 * `staleRevisionId` is a revision the server already reported as out of date (T12).
 */
export function decisionBlock(offer: ClientOffer | null, now: IsoDateTime, staleRevisionId: string | null): Block | null {
  if (!offer) return { kind: 'none', message: 'There is no open offer to answer.' };
  if (offer.revisionId === staleRevisionId || offer.state === 'Stale') {
    return {
      kind: 'stale',
      message: "The schedule changed, so this offer no longer fits. You can't accept it or ask to change it. Your provider is preparing a new one.",
    };
  }
  if (offer.state === 'Expired' || (offer.state === 'Published' && isExpired(offer, now))) {
    const when = offer.validUntil ? ` on ${formatShortDate(expiryDate(offer.validUntil))}` : '';
    return {
      kind: 'expired',
      message: `This offer expired${when}. You can't accept it or ask to change it. Your provider can send a new one.`,
    };
  }
  if (offer.state === 'Accepted' || offer.state === 'Confirmed') {
    return { kind: 'answered', message: 'You already accepted this offer.' };
  }
  if (offer.state !== 'Published') return { kind: 'closed', message: 'This offer is closed.' };
  return null;
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: 'refused' | 'stale' | 'denied' | 'error'; message: string };

const refused = (message: string): ActionResult<never> => ({ ok: false, kind: 'refused', message });

async function run<T>(call: () => Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }>): Promise<ActionResult<T>> {
  try {
    const r = await call();
    if (r.ok) return { ok: true, data: r.data };
    const kind = r.error.code === 'STALE_REVISION' ? 'stale' : r.error.code === 'ACCESS_DENIED' ? 'denied' : 'error';
    return { ok: false, kind, message: r.error.message };
  } catch (e) {
    return { ok: false, kind: 'error', message: `Couldn't reach Sela: ${(e as Error).message}` };
  }
}

export interface DecisionContext {
  now: IsoDateTime;
  staleRevisionId: string | null;
}

function findOption(offer: ClientOffer, optionId: string): ClientOption | undefined {
  return offer.options.find((o) => o.optionId === optionId);
}

/** Records the client's acceptance of one option. Never edits Jira (F6): the provider confirms separately. */
export async function acceptOffer(
  portal: ClientPortal,
  view: ClientRequestView,
  optionId: string,
  ctx: DecisionContext & { consented: boolean },
): Promise<ActionResult<ClientRequestView>> {
  const block = decisionBlock(view.offer, ctx.now, ctx.staleRevisionId);
  if (block) return refused(block.message);
  const offer = view.offer!;
  if (!findOption(offer, optionId)) return refused('That option is not part of this offer.');
  if (!ctx.consented) return refused('Tick the box to confirm what you are accepting.');
  return run(() =>
    portal.invoke('client.acceptOption', {
      requestId: view.requestId,
      revisionId: offer.revisionId,
      version: offer.version,
      optionId,
      expectedRevisionState: offer.state,
    }),
  );
}

/** Asks for a new offer with preferences. Closes the current offer; never a write instruction (SRS A03). */
export async function counterOffer(
  portal: ClientPortal,
  view: ClientRequestView,
  preferences: CounterPreferences,
  ctx: DecisionContext,
): Promise<ActionResult<ClientRequestView>> {
  const block = decisionBlock(view.offer, ctx.now, ctx.staleRevisionId);
  if (block) return refused(block.message);
  const p = preferences;
  if (!p.addLocks.length && !p.laterDate && !p.budget && !p.note?.trim()) {
    return refused('Protect a feature, pick a later date or write a note so your provider knows what to change.');
  }
  const offer = view.offer!;
  return run(() =>
    portal.invoke('client.counter', {
      requestId: view.requestId,
      revisionId: offer.revisionId,
      version: offer.version,
      preferences: { ...p, note: p.note?.trim() || null },
    }),
  );
}

/** True once the client has accepted, so withdrawal becomes a cancellation request (D5). */
export function hasAccepted(view: ClientRequestView): boolean {
  return view.status === 'Accepted' || view.status === 'Pending resolution' || view.status === 'Verified';
}

/** Withdraw before acceptance; retires any open offer. */
export async function withdrawRequest(portal: ClientPortal, view: ClientRequestView): Promise<ActionResult<ClientRequestView>> {
  if (view.status === 'Withdrawn') return refused('This request is already withdrawn.');
  if (hasAccepted(view)) return refused('You already accepted, so ask to cancel instead. Your provider reviews it with you.');
  return run(() => portal.invoke('client.withdraw', { requestId: view.requestId, revisionId: view.offer?.revisionId ?? null }));
}

/** D5: after acceptance, ask for a human-reviewed cancellation. Nothing is undone automatically. */
export async function askToCancel(
  portal: ClientPortal,
  view: ClientRequestView,
  optionId: string | null,
  reason: string,
): Promise<ActionResult<{ cancellationId: string; status: 'PendingReview' }>> {
  if (!hasAccepted(view) || !view.offer || !optionId) return refused('There is no accepted offer to cancel.');
  if (view.status === 'Verified') return refused('The change is already in your plan. Send your provider a new request instead.');
  if (!reason.trim()) return refused('Say why you want to cancel, so your provider can review it.');
  const offer = view.offer;
  return run(() =>
    portal.invoke('client.requestCancellation', {
      requestId: view.requestId,
      revisionId: offer.revisionId,
      optionId,
      reason: reason.trim(),
    }),
  );
}
