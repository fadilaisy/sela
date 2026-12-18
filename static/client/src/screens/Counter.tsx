// C2Counter: ask for a new offer with preferences and a message (SM02 counter).
// The counter carries preferences only, never a write instruction (SRS A03).
import { useId, useState } from 'react';
import { formatShortDate } from '../../../ui/format.ts';
import { Button, Card, Money, Notice, RadioCards } from '../../../ui/primitives/index.ts';
import { counterOffer } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { headline } from '../text.ts';
import { ErrorNotice, ProtectedChip, StatusPill, useReachable } from './common.tsx';

type Preference = 'date' | 'scope';

export function CounterScreen() {
  const app = useClientApp();
  const { view, block, sample, navigate, busy, protectedIds, selectedOptionId, portal, staleRevisionId } = app;
  const reachable = useReachable();
  const prefId = useId();
  const reasonId = useId();
  const [pref, setPref] = useState<Preference>('date');
  const [laterDate, setLaterDate] = useState('');
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const release = view.lastAgreed.releaseName;
  const target = view.lastAgreed.targetDate;
  const kept = view.lastAgreed.milestones.filter((m) => protectedIds.has(m.deliverableId));
  const option = view.offer?.options.find((o) => o.optionId === selectedOptionId) ?? view.offer?.options[0];

  const submit = async () => {
    setFormError(null);
    app.setError(null);
    if (pref === 'date' && laterDate && laterDate <= target) {
      setFormError(`Pick a date after ${formatShortDate(target)}, or leave it empty.`);
      return;
    }
    app.setBusy(true);
    const r = await counterOffer(
      portal,
      view,
      {
        addLocks: kept.map((k) => k.deliverableId),
        budget: null,
        laterDate: pref === 'date' && laterDate ? laterDate : null,
        note: message,
      },
      { now: portal.now(), staleRevisionId },
    );
    app.setBusy(false);
    if (!r.ok) {
      if (r.kind === 'stale' && view.offer) {
        app.markStale(view.offer);
        await app.reload();
        navigate('request');
        return;
      }
      if (r.kind === 'refused') setFormError(r.message);
      else app.setError(r.message);
      return;
    }
    app.setNote('countered');
    await app.reload();
    navigate('request');
  };

  return (
    <ClientPage
      screen="counter"
      stage="offer"
      title="Ask for a new offer"
      status={<StatusPill view={view} block={block} />}
      sub="Your provider gets this and searches again with your choices locked in."
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice />
      {block && (
        <Notice tone="warning" title="You can't ask to change this offer">
          <span id={reasonId}>{block.message}</span>
        </Notice>
      )}
      {/* Mobbin: Deel request changes (numbered form steps inside the card); Upwork approve offer (ink action, text cancel, note) */}
      <Card title={`New offer for ${headline(view)}`}>
        <form
          className="sela-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <ol className="sela-form-steps">
            <li>
              <div className="sela-stack sela-stack--tight">
                <span className="sela-field__label">Keep in the {release} launch</span>
                {kept.length ? (
                  <ul className="sela-chips sela-chips--plain">
                    {kept.map((k) => (
                      <li key={k.deliverableId}><ProtectedChip name={k.name} /></li>
                    ))}
                  </ul>
                ) : (
                  <span className="sela-muted">
                    Nothing protected yet.{' '}
                    <button type="button" className="sela-link" onClick={() => navigate('compare')}>Protect features on the compare page</button>
                  </span>
                )}
              </div>
            </li>
            <li>
              <div className="sela-stack sela-stack--tight">
                <span id={prefId} className="sela-field__label">If it can't all fit by {formatShortDate(target)}</span>
                <RadioCards
                  labelledBy={prefId}
                  className="sela-radio-list"
                  value={pref}
                  onChange={setPref}
                  options={[
                    {
                      value: 'date',
                      content: (
                        <>
                          <span className="sela-choice__name">Move the date, keep these features</span>
                          <span className="sela-choice__line">A later delivery is fine if the protected features stay</span>
                        </>
                      ),
                    },
                    {
                      value: 'scope',
                      content: (
                        <>
                          <span className="sela-choice__name">Keep {formatShortDate(target)}, show me what else could move</span>
                          <span className="sela-choice__line">I'd rather lose other features than the date</span>
                        </>
                      ),
                    },
                  ]}
                />
                {pref === 'date' && (
                  <label className="sela-field">
                    <span className="sela-field__label">Latest delivery date that works (optional)</span>
                    <input
                      type="date"
                      className="sela-input"
                      min={target}
                      value={laterDate}
                      onChange={(e) => setLaterDate(e.target.value)}
                    />
                  </label>
                )}
              </div>
            </li>
            <li>
              <label className="sela-field">
                <span className="sela-field__label">Note for your provider</span>
                <textarea
                  className="sela-textarea"
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="For example: our support team uses Saved filters every day, so it needs to ship with the launch."
                />
              </label>
            </li>
          </ol>
          {formError && <p role="alert" className="sela-field__error">{formError}</p>}
          {option && (
            <p className="sela-muted">
              Sending this closes the current <Money value={option.customerPrice} inline /> offer. You'll get a new one to review.
            </p>
          )}
          <div className="sela-actions">
            <Button type="submit" variant="primary" disabled={!!block || busy} aria-describedby={block ? reasonId : undefined}>
              Send to provider
            </Button>
            <Button variant="quiet" onClick={() => navigate('compare')}>Cancel</Button>
          </div>
          <p className="sela-proposal__note">Your provider searches again with these choices and sends a new offer. Nothing in your plan changes.</p>
        </form>
      </Card>
    </ClientPage>
  );
}
