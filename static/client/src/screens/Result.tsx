// C4 result. The client's own decision and the provider's confirmation are two
// separate cards (F6, F14). Pending resolution uses the stage tint and never the
// success colour; only a checked (Resolved) request shows "Verified".
import { formatShortDate, listText } from '../../../ui/format.ts';
import { Button, Card, Money, Notice } from '../../../ui/primitives/index.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { acceptedOption, headline, laterReleaseName, staying } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';

type StepState = 'done' | 'busy' | 'todo';

function ProgressStep({ state, title, detail }: { state: StepState; title: string; detail: string }) {
  return (
    <li className={`sela-progress-step is-${state}`}>
      <span className="sela-progress-step__dot" aria-hidden="true" />
      <span className="sela-progress-step__text">
        <span className="sela-progress-step__title">
          {title}
          <span className="sela-visually-hidden">{state === 'done' ? ' (done)' : state === 'busy' ? ' (in progress)' : ' (not yet)'}</span>
        </span>
        <span className="sela-meta">{detail}</span>
      </span>
    </li>
  );
}

function ProviderConfirmation() {
  const { view } = useClientApp();
  const confirmed = view.status === 'Pending resolution' || view.status === 'Verified';
  const done = view.status === 'Verified';
  const pill = done ? (
    <span className="sela-pill sela-pill--success">Verified</span>
  ) : confirmed ? (
    <span className="sela-pill sela-pill--pending">Confirmed, not checked yet</span>
  ) : (
    <span className="sela-pill sela-pill--pending">Waiting for provider confirmation</span>
  );
  return (
    <Card title="Provider confirmation" meta={pill} className="sela-provider-card">
      <p>
        {done
          ? 'Your provider confirmed, and every change was made and read back. The plan below is now in effect.'
          : confirmed
            ? 'Your provider confirmed. The changes are going in now and have not been checked yet. Your previous plan stays in effect until they are.'
            : "Your provider hasn't confirmed yet. Until they do, nothing in your plan changes."}
      </p>
      <ol className="sela-progress-steps" aria-label="Provider progress">
        <ProgressStep state={confirmed ? 'done' : 'busy'} title="Your provider confirms" detail={confirmed ? 'Confirmed' : 'Waiting for your provider'} />
        <ProgressStep state={done ? 'done' : confirmed ? 'busy' : 'todo'} title="Plan updated" detail={done ? 'Updated' : confirmed ? 'Updating now' : 'After your provider confirms'} />
        <ProgressStep state={done ? 'done' : 'todo'} title="Checked" detail={done ? 'Every change read back and matches' : 'After the update'} />
      </ol>
    </Card>
  );
}

function SampleProvider() {
  const { portal, view, reload, setError, setBusy, busy } = useClientApp();
  if (!portal.sample || view.status === 'Verified') return null;
  const step = view.status === 'Accepted' ? 'confirm' : 'apply';
  const act = async () => {
    setBusy(true);
    const r = await portal.sample!.actAsProvider(step);
    setBusy(false);
    if (!r.ok) setError(r.error.message);
    await reload();
  };
  return (
    <Notice
      title="Sample only"
      action={<Button onClick={() => void act()} disabled={busy}>{step === 'confirm' ? 'Play the provider: confirm' : 'Play the provider: update the plan'}</Button>}
    >
      In the sample there is no provider on the other side. Use this to see the next step.
    </Notice>
  );
}

export function ResultScreen() {
  const { view, block, sample, navigate, busy, acceptedOptionId, note } = useClientApp();
  const reachable = useReachable();
  const option = acceptedOption(view, acceptedOptionId);
  const release = view.lastAgreed.releaseName;
  const done = view.status === 'Verified';
  const confirmed = view.status === 'Pending resolution';
  const title = done ? `${headline(view)} is in the ${release} launch` : confirmed ? 'Updating your plan' : 'Waiting for provider confirmation';

  return (
    <ClientPage
      screen="result"
      stage="confirm"
      title={title}
      status={<StatusPill view={view} block={block} />}
      sub={done ? 'Your plan below is the one now in effect.' : 'You accepted. Your provider confirms separately before anything changes.'}
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice />
      {note === 'cancellation-requested' && (
        <Notice title="Cancellation requested" live>
          Your provider reviews it with you. Nothing is undone automatically, and the steps below are on hold until then.
        </Notice>
      )}
      <div className="sela-split">
        <div className="sela-split__main sela-stack">
          <Card title="Your decision" meta={<span className="sela-pill sela-pill--decision">You accepted</span>}>
            {option ? (
              <dl className="sela-summary">
                <div>
                  <dt>Option</dt>
                  <dd>{option.label}</dd>
                </div>
                <div>
                  <dt>Added to your fixed price</dt>
                  <dd><Money value={option.customerPrice} /></dd>
                </div>
                <div>
                  <dt>Delivered</dt>
                  <dd>{formatShortDate(option.deliveryDate)}</dd>
                </div>
              </dl>
            ) : (
              <p>You accepted one option of offer {view.offer?.version}.</p>
            )}
          </Card>
          <ProviderConfirmation />
          <SampleProvider />
        </div>
        {option && (
          <Card as="aside" className="sela-split__side" title={done ? 'Your plan now' : 'Your plan once updated'}>
            <div className="sela-stack sela-stack--tight">
              <span className="sela-field__label">{release} launch</span>
              <ul className="sela-plan">
                {[...option.added, ...staying(view, option)].map((m) => (
                  <li key={m.deliverableId}><span className="sela-plan__name">{m.name}</span></li>
                ))}
              </ul>
            </div>
            {option.deferred.length > 0 && (
              <div className="sela-stack sela-stack--tight">
                <span className="sela-field__label">{laterReleaseName(option)} release</span>
                <p>{listText(option.deferred.map((d) => d.name))}</p>
              </div>
            )}
            <span className="sela-meta">
              {done ? 'This replaces your previous plan.' : 'Your previous plan stays in effect until every change is checked.'}
            </span>
          </Card>
        )}
      </div>
      {!done && (
        <div className="sela-actions">
          <Button variant="danger" onClick={() => navigate('withdraw')}>Ask to cancel</Button>
          <Button variant="quiet" onClick={() => navigate('request')}>Back to request</Button>
        </div>
      )}
    </ClientPage>
  );
}
