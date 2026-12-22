// CWithdraw. Before acceptance the client withdraws and every open offer closes.
// After acceptance there is no automatic withdrawal (D5): the client asks for a
// cancellation that the provider reviews.
import { useId, useState } from 'react';
import { Button, Card, HoldToConfirm } from '../../../ui/primitives/index.ts';
import { askToCancel, hasAccepted, withdrawRequest } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { acceptedOption, headline } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';

export function WithdrawScreen() {
  const app = useClientApp();
  const { view, block, sample, navigate, busy, portal } = app;
  const reachable = useReachable();
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const reasonHintId = useId();
  const accepted = hasAccepted(view);
  const release = view.lastAgreed.releaseName;
  const back = () => navigate(accepted ? 'result' : 'request');

  const withdraw = async () => {
    setFormError(null);
    app.setBusy(true);
    const r = await withdrawRequest(portal, view);
    app.setBusy(false);
    if (!r.ok) {
      // The server says the client already accepted: reload and offer the cancellation path.
      await app.reload();
      if (r.kind === 'refused') setFormError(r.message);
      else app.setError(r.message);
      return;
    }
    app.setNote('withdrawn');
    await app.reload();
    navigate('request');
  };

  const cancel = async () => {
    setFormError(null);
    app.setBusy(true);
    const r = await askToCancel(portal, view, acceptedOption(view, app.acceptedOptionId)?.optionId ?? null, reason);
    app.setBusy(false);
    if (!r.ok) {
      if (r.kind === 'refused') setFormError(r.message);
      else app.setError(r.message);
      return;
    }
    app.setNote('cancellation-requested');
    navigate('result');
  };

  return (
    <ClientPage
      screen="withdraw"
      stage="offer"
      title={headline(view, view.offer ?? app.staleOffer)}
      status={<StatusPill view={view} block={block} />}
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice />
      {accepted ? (
        <Card title="Ask to cancel your acceptance?">
          <p>
            You already accepted this offer, so it can't be withdrawn automatically. Your provider reviews a cancellation request with you,
            and nothing is undone until then.
          </p>
          <form className="sela-form" onSubmit={(e) => e.preventDefault()}>
            <label className="sela-field">
              <span className="sela-field__label">Why do you want to cancel?</span>
              <textarea
                className="sela-textarea"
                rows={3}
                aria-required="true"
                aria-invalid={formError ? true : undefined}
                aria-describedby={reasonHintId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {/* Live while typing: what is still missing, in neutral text. */}
            <span id={reasonHintId} className="sela-field__hint">
              {reason.trim() ? 'Your provider reads this when they review the request.' : 'Say why you want to cancel, so your provider can review it.'}
            </span>
            {formError && <p role="alert" className="sela-field__error sela-appear">{formError}</p>}
            <div className="sela-actions">
              {/* Outward: the request goes to your provider. Hold to send, or confirm in two steps. */}
              <HoldToConfirm
                variant="danger"
                onConfirm={cancel}
                disabled={busy || !reason.trim()}
                prompt="Send the cancellation request to your provider now?"
                confirmLabel="Yes, request cancellation"
                doneHint="Sending"
                disabledHint={busy ? 'Working' : 'Say why first, then hold to send'}
              >
                Request cancellation
              </HoldToConfirm>
              <Button onClick={back}>Keep my acceptance</Button>
            </div>
          </form>
        </Card>
      ) : (
        <Card title="Withdraw this request?">
          <p>
            Your provider stops working on {headline(view, view.offer ?? app.staleOffer)} and any open offer closes. Your current plan for the{' '}
            {release} launch stays exactly as it is.
          </p>
          <p className="sela-muted">You can send a new request at any time.</p>
          {formError && <p role="alert" className="sela-field__error sela-appear">{formError}</p>}
          <div className="sela-actions">
            {/* Irreversible: every open offer closes. Hold to withdraw, or confirm in two steps. */}
            <HoldToConfirm
              variant="danger"
              onConfirm={withdraw}
              disabled={busy}
              prompt={`Withdraw ${headline(view, view.offer ?? app.staleOffer)} now? Any open offer closes.`}
              confirmLabel="Yes, withdraw"
              doneHint="Withdrawing"
              disabledHint="Working"
            >
              Withdraw request
            </HoldToConfirm>
            <Button onClick={back}>Keep request</Button>
          </div>
        </Card>
      )}
    </ClientPage>
  );
}
