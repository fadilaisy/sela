// C3 accept with explicit consent: a summary of exactly what is accepted and a
// checkbox. Acceptance records the client's decision only; the provider confirms
// separately and nothing in Jira changes until then (F6).
import { useId, useState } from 'react';
import { formatMoney, formatShortDate } from '../../../ui/format.ts';
import { Button, Card, HoldToConfirm, Money, Notice } from '../../../ui/primitives/index.ts';
import { acceptOffer, expiryDate } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { laterReleaseName, movesText, staying } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';
import { playResultArrival } from './Result.tsx';

export function AcceptScreen() {
  const app = useClientApp();
  const { view, block, sample, navigate, busy, selectedOptionId, portal, staleRevisionId } = app;
  const reachable = useReachable();
  const [consented, setConsented] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const reasonId = useId();
  const consentId = useId();
  const consentStateId = useId();
  const offer = view.offer;
  const option = offer?.options.find((o) => o.optionId === selectedOptionId) ?? null;
  const release = view.lastAgreed.releaseName;

  const submit = async () => {
    if (!offer || !option) return;
    setFormError(null);
    app.setError(null);
    app.setBusy(true);
    const r = await acceptOffer(portal, view, option.optionId, { consented, now: portal.now(), staleRevisionId });
    app.setBusy(false);
    if (!r.ok) {
      if (r.kind === 'stale') {
        // T12: the server says the offer is out of date. Keep it readable, never accepted.
        app.markStale(offer);
        await app.reload();
        navigate('request');
        return;
      }
      if (r.kind === 'refused') setFormError(r.message);
      else app.setError(r.message);
      return;
    }
    app.setAcceptedOptionId(option.optionId);
    await app.reload();
    playResultArrival();
    navigate('result');
  };

  const delivered = option ? formatShortDate(option.deliveryDate) : '';
  const rows = option
    ? [
        ...option.added.map((a) => ({ id: a.deliverableId, name: a.name, note: `Added to ${release}`, when: delivered, amount: <Money value={option.customerPrice} /> })),
        ...staying(view, option).map((m) => ({ id: m.deliverableId, name: m.name, note: `Stays in ${release}`, when: delivered, amount: <span className="sela-muted">In your fixed price</span> })),
        ...option.deferred.map((d) => ({ id: d.deliverableId, name: d.name, note: `Moves to the ${laterReleaseName(option)} release`, when: `${laterReleaseName(option)} release`, amount: <span className="sela-muted">In your fixed price</span> })),
      ]
    : [];

  return (
    <ClientPage
      screen="accept"
      stage="offer"
      title="Accept the offer"
      status={<StatusPill view={view} block={block} />}
      sub={offer ? `Offer ${offer.version}${offer.validUntil ? ` · answer by ${formatShortDate(expiryDate(offer.validUntil))}` : ''}` : undefined}
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice />
      <div className="sela-actions">
        <Button variant="quiet" onClick={() => navigate('compare')}>Back to compare</Button>
      </div>
      {block && (
        <Notice tone="warning" title="You can't accept this offer">
          <span id={reasonId}>{block.message}</span>
        </Notice>
      )}
      {!option && !block && <Notice title="Choose an option on the compare page first." />}
      {offer && option && (
        // Mobbin: Upwork approve offer (status line, milestones table, total, terms checkbox, Approve / Edit / Decline)
        <Card className="sela-proposal" title={option.label}>
          <dl className="sela-proposal__status">
            <div>
              <dt>Status</dt>
              <dd className="sela-proposal__state">{block ? 'Not available' : 'Waiting for your answer'}</dd>
            </div>
            <div>
              <dt>Offer</dt>
              <dd>Offer {offer.version} · {offer.validUntil ? `answer by ${formatShortDate(expiryDate(offer.validUntil))}` : 'no deadline set'}</dd>
            </div>
          </dl>
          <div className="sela-proposal__table" role="table" aria-label="What you accept">
            <div role="row" className="sela-proposal__row sela-proposal__row--head">
              <span role="columnheader">Feature</span>
              <span role="columnheader">Delivery</span>
              <span role="columnheader">Amount</span>
            </div>
            {rows.map((r) => (
              <div role="row" key={r.id} className="sela-proposal__row">
                <span role="cell" className="sela-proposal__name">
                  <span>{r.name}</span>
                  <span className="sela-meta">{r.note}</span>
                </span>
                <span role="cell">{r.when}</span>
                <span role="cell" className="sela-proposal__amount">{r.amount}</span>
              </div>
            ))}
          </div>
          <p className="sela-proposal__total">
            Added to your fixed price: <Money value={option.customerPrice} animate />
          </p>
          {option.assumptions.length > 0 && (
            <div className="sela-stack sela-stack--tight">
              <span className="sela-field__label">Assumptions</span>
              <ul className="sela-bullets">
                {option.assumptions.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </div>
          )}
          {/* Accepting is the hold below; the form never submits on its own. */}
          <form className="sela-form" onSubmit={(e) => e.preventDefault()}>
            <label className="sela-consent" htmlFor={consentId}>
              <input
                id={consentId}
                type="checkbox"
                checked={consented}
                disabled={!!block}
                aria-describedby={consentStateId}
                onChange={(e) => setConsented(e.target.checked)}
              />
              <span>
                I agree to add <Money value={option.customerPrice} inline /> to the fixed price and {movesText(option)}.
              </span>
            </label>
            {/* Live feedback on the consent state, in neutral text: what the tick unlocks. */}
            <span id={consentStateId} className="sela-field__hint">
              {block ? 'This offer can no longer be accepted.' : consented ? 'Ticked. Hold Accept offer to send your answer.' : 'Tick the box to accept this option.'}
            </span>
            {formError && <p role="alert" className="sela-field__error sela-appear">{formError}</p>}
            <div className="sela-actions">
              {/* Outward: your answer goes to the provider. Hold to accept, or confirm in two steps. */}
              <HoldToConfirm
                onConfirm={submit}
                disabled={!!block || !consented || busy}
                prompt={`Accept ${option.label} for ${formatMoney(option.customerPrice)} now? Your provider is told at once.`}
                confirmLabel="Yes, accept"
                doneHint="Sending your answer"
                disabledHint={block ? block.message : busy ? 'Working' : 'Tick the box above to accept'}
              >
                Accept offer
              </HoldToConfirm>
              <Button disabled={!!block || busy} aria-describedby={block ? reasonId : undefined} onClick={() => navigate('counter')}>
                Ask for a new offer
              </Button>
              <Button variant="quiet" onClick={() => navigate('withdraw')}>Withdraw request</Button>
            </div>
            <p className="sela-proposal__note">
              Accepting records your decision only. Your provider confirms it before anything in your plan changes. To change the offer first, ask
              for a new one.
            </p>
          </form>
        </Card>
      )}
    </ClientPage>
  );
}
