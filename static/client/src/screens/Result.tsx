// C4 result. The client's own decision and the provider's confirmation are two
// separate cards (F6, F14). Pending resolution uses the stage tint and never the
// success colour; only a checked (Resolved) request shows "Verified".
//
// Connected progress: when the request moves on while the page is open, the track
// and the timeline advance one step at a time, and everything that says how far it
// got (title, pills, notes) follows the steps as drawn. "Verified" therefore shows
// only once the last step is reached, never while the track is still moving.
import { useEffect, useState } from 'react';
import type { ClientOption, ClientRequestView } from '../../../../src/shared/api.ts';
import { formatShortDate, listText } from '../../../ui/format.ts';
import { useStepProgress, type ProgressState } from '../../../ui/motion.ts';
import { Button, Card, Money, Notice, Timeline, VerifiedHero } from '../../../ui/primitives/index.ts';
import { moneyStat, verifiedSub } from '../../../ui/primitives/VerifiedHero.tsx';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { acceptedOption, headline, laterReleaseName, staying } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';

type Phase = 'accepted' | 'confirmed' | 'done';

const KEYS = ['accepted', 'confirm', 'update', 'check'] as const;

function phaseOf(view: ClientRequestView): Phase {
  return view.status === 'Verified' ? 'done' : view.status === 'Pending resolution' ? 'confirmed' : 'accepted';
}

/** The four steps after acceptance, as states. */
export function targetSteps(phase: Phase): ProgressState[] {
  const confirmed = phase !== 'accepted';
  const done = phase === 'done';
  return ['done', confirmed ? 'done' : 'current', done ? 'done' : confirmed ? 'current' : 'todo', done ? 'done' : 'todo'];
}

/** How far the drawn steps got: "done" only once the last step is drawn done. */
function shownPhase(shown: ProgressState[]): Phase {
  return shown[3] === 'done' ? 'done' : shown[1] === 'done' ? 'confirmed' : 'accepted';
}

const TITLES: Record<(typeof KEYS)[number], string> = {
  accepted: 'You accepted',
  confirm: 'Your provider confirms',
  update: 'Plan updated',
  check: 'Checked',
};

/** Step title; the last one is named "Verified" only once it is drawn done. */
function stepTitle(key: (typeof KEYS)[number], state: ProgressState): string {
  return key === 'check' && state === 'done' ? 'Verified' : TITLES[key];
}

/**
 * Set when the client accepts on C3, so C4 opens with "You accepted" completing
 * and the provider step lighting up, instead of appearing already there.
 */
let playNextResult = false;
export function playResultArrival() {
  playNextResult = true;
}

// Mobbin: Selfridges decision pending (horizontal numbered track with the current step)
function ProgressTrack({ shown }: { shown: ProgressState[] }) {
  return (
    <ol className="sela-htrack" aria-label="Progress">
      {KEYS.map((key, i) => {
        const s = shown[i];
        return (
          <li key={key} className={`sela-htrack__step is-${s}`} aria-current={s === 'current' ? 'step' : undefined}>
            <span className="sela-htrack__label">
              {stepTitle(key, s)}
              <span className="sela-visually-hidden">{s === 'done' ? ' (done)' : s === 'current' ? ' (in progress)' : ' (not yet)'}</span>
            </span>
            <span className="sela-htrack__bar" aria-hidden="true">
              <span className="sela-htrack__fill" />
              <span className="sela-htrack__num">{i + 1}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Mobbin: Selfridges decision pending (info pair: what happened / timeframe)
function InfoPair({ phase }: { phase: Phase }) {
  const { view } = useClientApp();
  const pair = {
    accepted: ['Your acceptance is recorded', 'Your provider confirms next. Until they do, nothing in your plan changes.'],
    confirmed: ['Your provider confirmed', 'The changes are going in and each one is read back. Your previous plan stays in effect until then.'],
    done: ['Every change was made and read back', `The plan for the ${view.lastAgreed.releaseName} launch below is now in effect.`],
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
function ProviderConfirmation({ shown }: { shown: ProgressState[] }) {
  const phase = shownPhase(shown);
  const confirmed = phase !== 'accepted';
  const done = phase === 'done';
  const pill = done ? (
    <span className="sela-pill sela-pill--success">Verified</span>
  ) : confirmed ? (
    <span className="sela-pill sela-pill--pending">Confirmed, not checked yet</span>
  ) : (
    <span className="sela-pill sela-pill--pending">Waiting for provider confirmation</span>
  );
  const detail: Record<string, string> = {
    accepted: 'Recorded. Nothing in your plan changed.',
    confirm: confirmed ? 'Confirmed' : 'Waiting for your provider',
    update: shown[2] === 'done' ? 'Updated' : shown[2] === 'current' ? 'Updating now' : 'After your provider confirms',
    check: done ? 'Every change read back and matches' : 'After the update, each change is read back',
  };
  return (
    <Card title="Provider confirmation" meta={pill} className="sela-provider-card">
      <p>
        {done
          ? 'Your provider confirmed, and every change was made and read back. The plan below is now in effect.'
          : confirmed
            ? 'Your provider confirmed. The changes are going in now and have not been checked yet. Your previous plan stays in effect until they are.'
            : "Your provider hasn't confirmed yet. Until they do, nothing in your plan changes."}
      </p>
      <Timeline
        label="Provider progress"
        className="sela-timeline--live"
        items={KEYS.map((key, i) => ({
          key,
          state: shown[i],
          title: key === 'check' && done ? 'All changes verified' : stepTitle(key, shown[i]),
          detail: detail[key],
          chip: shown[i] === 'current' ? 'In progress' : undefined,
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

/**
 * Peak-end hero once every change is verified, from the client view only: the
 * added feature, the launch date, the features the client protected that stayed,
 * the price, how many features moved and how many changes were checked.
 */
function ResultHero({ option }: { option: ClientOption | null }) {
  const { view, protectedIds } = useClientApp();
  const target = view.lastAgreed.targetDate;
  const kept = option
    ? staying(view, option).filter((m) => protectedIds.has(m.deliverableId)).map((m) => m.name)
    : view.clientLocks.map((l) => l.name);
  const changes = option ? option.added.length + option.deferred.length : 0;
  return (
    <VerifiedHero
      source={view.mode === 'sample' ? 'Verified in sample' : 'Verified in Jira'}
      headline={`${headline(view)} is in your ${formatShortDate(target)} launch.`}
      sub={verifiedSub(target, option?.deliveryDate ?? target, kept)}
      stats={
        option
          ? [
              moneyStat('charge', 'Extra charge', option.customerPrice),
              { key: 'deferred', label: option.deferred.length === 1 ? 'Feature deferred' : 'Features deferred', value: option.deferred.length },
              { key: 'verified', label: 'Changes verified', value: changes, format: (n) => `${n}/${changes}` },
            ]
          : []
      }
    />
  );
}

const SHOWN_STATUS: Record<Phase, ClientRequestView['status']> = { accepted: 'Accepted', confirmed: 'Pending resolution', done: 'Verified' };

export function ResultScreen() {
  const { view, block, sample, navigate, busy, acceptedOptionId, note } = useClientApp();
  const reachable = useReachable();
  const option = acceptedOption(view, acceptedOptionId);
  const release = view.lastAgreed.releaseName;
  const [from] = useState<ProgressState[] | null>(() => (playNextResult ? ['current', 'todo', 'todo', 'todo'] : null));
  useEffect(() => {
    playNextResult = false;
  }, []);
  const shown = useStepProgress(targetSteps(phaseOf(view)), { from });
  const phase = shownPhase(shown);
  const done = phase === 'done';
  const confirmed = phase === 'confirmed';
  // The header pill follows the drawn steps too, so it can't say "Verified" early.
  const statusView = view.status in { Accepted: 1, 'Pending resolution': 1, Verified: 1 } ? { ...view, status: SHOWN_STATUS[phase] } : view;
  const title = done ? `${headline(view)} is in the ${release} launch` : confirmed ? 'Updating your plan' : 'Waiting for provider confirmation';

  return (
    <ClientPage
      screen="result"
      stage="confirm"
      title={title}
      status={<StatusPill view={statusView} block={block} />}
      sub={done ? 'Your plan below is the one now in effect.' : 'You accepted. Your provider confirms separately before anything changes.'}
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
      done={done}
    >
      <ErrorNotice />
      {/* Peak-end: only once the last step is drawn done (never while pending). */}
      {done && <ResultHero option={option} />}
      {note === 'cancellation-requested' && (
        <Notice title="Cancellation requested" live className="sela-appear">
          Your provider reviews it with you. Nothing is undone automatically, and the steps below are on hold until then.
        </Notice>
      )}
      <ProgressTrack shown={shown} />
      <InfoPair phase={phase} />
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
          <ProviderConfirmation shown={shown} />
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
              {done ? 'This replaces your previous plan.' : 'Your previous plan stays in effect until every change is checked.'}
            </span>
          </Card>
        )}
      </div>
      {view.status !== 'Verified' && (
        <div className="sela-actions">
          <Button variant="danger" onClick={() => navigate('withdraw')}>Ask to cancel</Button>
          <Button variant="quiet" onClick={() => navigate('request')}>Back to request</Button>
        </div>
      )}
    </ClientPage>
  );
}
