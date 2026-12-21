// C4 result. The client's own decision and the provider's confirmation are two
// separate cards (F6, F14). Pending resolution uses the stage tint and never the
// success colour; only a checked (Resolved) request shows "Verified".
import { formatShortDate, listText } from '../../../ui/format.ts';
import { Button, Card, Money, Notice, Timeline, type TimelineState } from '../../../ui/primitives/index.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { acceptedOption, headline, laterReleaseName, staying } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';

type Phase = 'accepted' | 'confirmed' | 'done';

function usePhase(): Phase {
  const { view } = useClientApp();
  return view.status === 'Verified' ? 'done' : view.status === 'Pending resolution' ? 'confirmed' : 'accepted';
}

/** The four steps after acceptance. "Verified" names the last one only once it is checked. */
function steps(phase: Phase, sample: boolean): { key: string; title: string; state: TimelineState }[] {
  const confirmed = phase !== 'accepted';
  const done = phase === 'done';
  return [
    { key: 'accepted', title: 'You accepted', state: 'done' },
    { key: 'confirm', title: 'Your provider confirms', state: confirmed ? 'done' : 'current' },
    { key: 'update', title: 'Plan updated', state: done ? 'done' : confirmed ? 'current' : 'todo' },
    { key: 'check', title: done ? (sample ? 'Sample checked' : 'Verified in Jira') : 'Checked', state: done ? 'done' : 'todo' },
  ];
}

// Mobbin: Selfridges decision pending (horizontal numbered track with the current step)
function ProgressTrack() {
  const phase = usePhase();
  const { sample } = useClientApp();
  return (
    <ol className="sela-htrack" aria-label="Progress">
      {steps(phase, sample).map((s, i) => (
        <li key={s.key} className={`sela-htrack__step is-${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
          <span className="sela-htrack__label">
            {s.title}
            <span className="sela-visually-hidden">{s.state === 'done' ? ' (done)' : s.state === 'current' ? ' (in progress)' : ' (not yet)'}</span>
          </span>
          <span className="sela-htrack__bar" aria-hidden="true">
            <span className="sela-htrack__num">{i + 1}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

// Mobbin: Selfridges decision pending (info pair: what happened / timeframe)
function InfoPair() {
  const phase = usePhase();
  const { view, sample } = useClientApp();
  const pair = {
    accepted: ['Your acceptance is recorded', 'Your provider confirms next. Until they do, nothing in your plan changes.'],
    confirmed: ['Your provider confirmed', 'The changes are going in and each one is read back. Your previous plan stays in effect until then.'],
    done: sample ? ['Sample changes applied', 'No live Jira issues or release dates changed.'] : ['Every change was made and read back', `The plan for the ${view.lastAgreed.releaseName} launch below is now in effect.`],
  }[phase];
  return (
    <div className="sela-infopair">
      <div>
        <span className="sela-infopair__title">What happened</span>
        <span>{pair[0]}</span>
      </div>
      <div>
        <span className="sela-infopair__title">What happens next</span>
        <span>{pair[1]}</span>
      </div>
    </div>
  );
}

// Mobbin: Hers status timeline (done steps checked, current dot with "In progress", future muted)
function ProviderConfirmation() {
  const phase = usePhase();
  const { sample } = useClientApp();
  const confirmed = phase !== 'accepted';
  const done = phase === 'done';
  const pill = done ? (
    <span className="sela-pill sela-pill--success">{sample ? 'Sample changes applied' : 'Verified in Jira'}</span>
  ) : confirmed ? (
    <span className="sela-pill sela-pill--pending">Confirmed, not checked yet</span>
  ) : (
    <span className="sela-pill sela-pill--pending">Waiting for provider confirmation</span>
  );
  const detail: Record<string, string> = {
    accepted: 'Recorded. Nothing in your plan changed.',
    confirm: confirmed ? 'Confirmed' : 'Waiting for your provider',
    update: done ? 'Updated' : confirmed ? 'Updating now' : 'After your provider confirms',
    check: sample ? (done ? 'Checked against the sample plan' : 'Checks are simulated') : done ? 'Every change read back and matches' : 'After the update, each change is read back',
  };
  return (
    <Card title="Provider confirmation" meta={pill} className="sela-provider-card">
      <p>
        {done
          ? sample ? 'The demo applied and checked these changes in sample data only.' : 'Your provider confirmed, and every change was made and read back. The plan below is now in effect.'
          : confirmed
            ? 'Your provider confirmed. The changes are going in now and have not been checked yet. Your previous plan stays in effect until they are.'
            : "Your provider hasn't confirmed yet. Until they do, nothing in your plan changes."}
      </p>
      <Timeline
        label="Provider progress"
        items={steps(phase, sample).map((s) => ({
          ...s,
          title: s.key === 'check' && done && !sample ? 'All changes verified' : s.title,
          detail: detail[s.key],
          chip: s.state === 'current' ? 'In progress' : undefined,
        }))}
      />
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
      sub={done ? (sample ? 'This is the updated sample plan. No live Jira changes were made.' : 'Your plan below is the one now in effect.') : 'You accepted. Your provider confirms separately before anything changes.'}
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
      <ProgressTrack />
      <InfoPair />
      <div className="sela-split">
        <div className="sela-split__main sela-stack">
          {/* Mobbin: Selfridges decision pending (submission summary table with a status pill) */}
          <Card flush title="Your decision">
            {option ? (
              <div className="sela-summary-table" role="table" aria-label="Accepted option">
                <div role="row" className="sela-summary-table__row sela-summary-table__row--head">
                  <span role="columnheader">Option</span>
                  <span role="columnheader">Added to your fixed price</span>
                  <span role="columnheader">Delivered</span>
                  <span role="columnheader">Status</span>
                </div>
                <div role="row" className="sela-summary-table__row">
                  <span role="cell">{option.label}</span>
                  <span role="cell"><Money value={option.customerPrice} /></span>
                  <span role="cell">{formatShortDate(option.deliveryDate)}</span>
                  <span role="cell"><span className="sela-pill sela-pill--decision">You accepted</span></span>
                </div>
              </div>
            ) : (
              <p className="sela-summary-table__empty">
                You accepted one option of offer {view.offer?.version}. <span className="sela-pill sela-pill--decision">You accepted</span>
              </p>
            )}
          </Card>
          <ProviderConfirmation />
          <SampleProvider />
        </div>
        {option && (
          <Card as="aside" className="sela-split__side" title={done ? 'Your plan now' : 'Your plan once updated'}>
            <div className="sela-stack sela-stack--tight">
              <span className="sela-field__label">{release}</span>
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
              {done ? (sample ? 'This replaces the previous sample plan.' : 'This replaces your previous plan.') : 'Your previous plan stays in effect until every change is checked.'}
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
