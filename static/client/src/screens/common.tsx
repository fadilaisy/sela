// Pieces shared by the client screens. Client-safe data only (ClientRequestView).
import type { ClientOffer, ClientOption, ClientRequestView } from '../../../../src/shared/api.ts';
import { formatShortDate } from '../../../ui/format.ts';
import { Button, Card, LockIcon, Money } from '../../../ui/primitives/index.ts';
import { hasAccepted, expiryDate, type Block } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { MILESTONE_STATUS } from '../text.ts';

export function StatusPill({ view, block }: { view: ClientRequestView; block: Block | null }) {
  if (block?.kind === 'stale' && !hasAccepted(view)) return <span className="sela-pill">Offer out of date</span>;
  if (block?.kind === 'expired') return <span className="sela-pill">Offer expired</span>;
  switch (view.status) {
    case 'Awaiting estimate':
      return <span className="sela-pill">With your provider</span>;
    case 'Offer ready':
      return <span className="sela-pill sela-pill--stage">Offer waiting for you</span>;
    case 'Accepted':
      return <span className="sela-pill sela-pill--pending">Waiting for provider confirmation</span>;
    case 'Pending resolution':
      return <span className="sela-pill sela-pill--pending">Confirmed, updating your plan</span>;
    case 'Verified':
      return <span className="sela-pill sela-pill--success">Verified</span>;
    case 'Withdrawn':
      return <span className="sela-pill">Withdrawn</span>;
  }
}

export function ErrorNotice() {
  const { error, setError } = useClientApp();
  if (!error) return null;
  return (
    <div role="alert" className="sela-notice sela-notice--warning">
      <div className="sela-notice__body">
        <span className="sela-notice__title">That didn't go through</span>
        <span>{error}</span>
      </div>
      <button type="button" className="sela-btn sela-btn--quiet" onClick={() => setError(null)}>Dismiss</button>
    </div>
  );
}

/** Steps the client can open from the stepper right now. */
export function useReachable() {
  const { view, block, selectedOptionId } = useClientApp();
  const open = !!view.offer && !hasAccepted(view);
  return {
    request: true,
    compare: open,
    accept: open && !block && !!selectedOptionId,
    result: hasAccepted(view),
  };
}

/** Price, delivery date and quote expiry of one option (F8). */
export function OptionFacts({ offer, option, expired = false, showPrice = true }: { offer: ClientOffer; option: ClientOption; expired?: boolean; showPrice?: boolean }) {
  return (
    <dl className="sela-facts">
      {showPrice && (
        <div>
          <dt>Added to your fixed price</dt>
          <dd><Money value={option.customerPrice} /></dd>
        </div>
      )}
      <div>
        <dt>Delivered</dt>
        <dd>{formatShortDate(option.deliveryDate)}</dd>
      </div>
      <div>
        <dt>{expired ? 'Was valid until' : 'Answer by'}</dt>
        <dd>{offer.validUntil ? formatShortDate(expiryDate(offer.validUntil)) : 'No deadline set'}</dd>
      </div>
    </dl>
  );
}

export function ProtectedChip({ name }: { name: string }) {
  return (
    <span className="sela-protected">
      <LockIcon locked />
      <span>Protected: {name}</span>
    </span>
  );
}

export function CurrentPlanCard({ title = 'Your current plan' }: { title?: string }) {
  const { view } = useClientApp();
  const { lastAgreed } = view;
  return (
    <Card title={title} meta={`${lastAgreed.releaseName} · ${formatShortDate(lastAgreed.targetDate)} · fixed price`}>
      <ul className="sela-plan">
        {lastAgreed.milestones.map((m) => (
          <li key={m.deliverableId}>
            <span className="sela-plan__name">{m.name}</span>
            <span className="sela-meta">{MILESTONE_STATUS[m.status]}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** "Your request" side card: what the client asked for, what is protected, and withdraw. */
export function RequestAside() {
  const { view, navigate } = useClientApp();
  const accepted = hasAccepted(view);
  const closed = view.status === 'Withdrawn' || view.status === 'Verified';
  return (
    <Card as="aside" title="Your request" className="sela-split__side">
      <blockquote className="sela-quote">{view.desiredOutcome}</blockquote>
      {view.desiredDate && (
        <dl className="sela-facts">
          <div>
            <dt>Wanted by</dt>
            <dd>{formatShortDate(view.desiredDate)}</dd>
          </div>
        </dl>
      )}
      {view.clientLocks.length > 0 && (
        <ul className="sela-chips sela-chips--plain" aria-label="Protected features">
          {view.clientLocks.map((l) => (
            <li key={l.deliverableId}><ProtectedChip name={l.name} /></li>
          ))}
        </ul>
      )}
      {!closed && (
        <div className="sela-actions">
          <Button variant="danger" onClick={() => navigate('withdraw')}>
            {accepted ? 'Ask to cancel' : 'Withdraw request'}
          </Button>
        </div>
      )}
    </Card>
  );
}
