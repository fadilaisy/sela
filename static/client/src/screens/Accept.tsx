// C3 accept with explicit consent: a summary of exactly what is accepted and a
// checkbox. Acceptance records the client's decision only; the provider confirms
// separately and nothing in Jira changes until then (F6).
import { useId, useState } from 'react';
import { formatShortDate, listText } from '../../../ui/format.ts';
import { Button, Card, Money, Notice } from '../../../ui/primitives/index.ts';
import { acceptOffer, expiryDate } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { laterReleaseName, movesText, staying } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';

const NEXT = [
  { t: 'You accept', d: 'Nothing in the plan changes yet.' },
  { t: 'Your provider confirms', d: 'They check the plan is still current. If it changed, you get a fresh offer.' },
  { t: 'The plan is updated and checked', d: 'You see it here once every change is confirmed.' },
];

export function AcceptScreen() {
  const app = useClientApp();
  const { view, block, sample, navigate, busy, selectedOptionId, portal, staleRevisionId } = app;
  const reachable = useReachable();
  const [consented, setConsented] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const reasonId = useId();
  const consentId = useId();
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
    navigate('result');
  };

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
        <div className="sela-split">
          <Card className="sela-split__main" title={option.label}>
            <dl className="sela-summary" aria-label="What you accept">
              <div>
                <dt>Added to the {release} launch</dt>
                <dd>{listText(option.added.map((a) => a.name)) || 'Nothing'}</dd>
              </div>
              <div>
                <dt>Moves to the {laterReleaseName(option)} release</dt>
                <dd>{listText(option.deferred.map((d) => d.name)) || 'Nothing'}</dd>
              </div>
              <div>
                <dt>Stays in the launch</dt>
                <dd>{listText(staying(view, option).map((m) => m.name)) || 'Nothing'}</dd>
              </div>
              <div>
                <dt>Delivered</dt>
                <dd>{formatShortDate(option.deliveryDate)}</dd>
              </div>
              <div>
                <dt>Added to your fixed price</dt>
                <dd><Money value={option.customerPrice} /></dd>
              </div>
              {option.assumptions.length > 0 && (
                <div>
                  <dt>Assumptions</dt>
                  <dd>
                    <ul className="sela-bullets">
                      {option.assumptions.map((a) => <li key={a}>{a}</li>)}
                    </ul>
                  </dd>
                </div>
              )}
            </dl>
            <form
              className="sela-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <label className="sela-consent" htmlFor={consentId}>
                <input
                  id={consentId}
                  type="checkbox"
                  checked={consented}
                  disabled={!!block}
                  onChange={(e) => setConsented(e.target.checked)}
                />
                <span>
                  I agree to add <Money value={option.customerPrice} inline /> to the fixed price and {movesText(option)}.
                </span>
              </label>
              {formError && <p role="alert" className="sela-field__error">{formError}</p>}
              <div className="sela-actions">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!!block || !consented || busy}
                  aria-describedby={block ? reasonId : undefined}
                >
                  Accept offer
                </Button>
                <Button onClick={() => navigate('compare')}>Not yet</Button>
              </div>
            </form>
          </Card>
          <Card as="aside" className="sela-split__side" title="What happens next">
            <ol className="sela-next">
              {NEXT.map((n) => (
                <li key={n.t}>
                  <span className="sela-next__title">{n.t}</span>
                  <span className="sela-muted">{n.d}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}
    </ClientPage>
  );
}
