// P4: confirm the accepted option and apply it (P4), the stale state when Jira
// changed after acceptance (P4Stale), and the execution result (PResult).
import { useEffect, useState } from 'react';
import type { ProviderRequestView } from '../../../../src/shared/api.ts';
import type { IssueChange, OfferOption, OfferRevision } from '../../../../src/shared/types.ts';
import { findMaterialChanges, type ConsentView, type MaterialChange } from '../../../../src/consent/index.ts';
import { checkPlan } from '../../../../src/solver/solver.ts';
import { clientLockedIssues, currentRevision, deferredIssues, issueName, solverInputFor } from '../../../ui/data/model.ts';
import { dateInZone, formatDateTime, formatWeekdayDate, listText } from '../../../ui/format.ts';
import { useStepProgress, type ProgressState } from '../../../ui/motion.ts';
import { Button, Card, CountUp, HoldToConfirm, Notice, Timeline, VerifiedHero, type TimelineItem } from '../../../ui/primitives/index.ts';
import { moneyStat, verifiedSub } from '../../../ui/primitives/VerifiedHero.tsx';
import { useProviderApp } from '../App.tsx';
import { Page } from '../shell.tsx';
import { breadcrumb, ErrorNotice, requestedName } from './common.tsx';

function releaseNames(view: ProviderRequestView, ids: string[]): string {
  if (!ids.length) return 'No release';
  const names: Record<string, string> = {
    [view.baseline.sourceRelease.id]: view.baseline.sourceRelease.name,
    [view.baseline.laterRelease.id]: view.baseline.laterRelease.name,
  };
  return ids.map((id) => names[id] ?? id).join(', ');
}

function ChangeRows({ view, changes }: { view: ProviderRequestView; changes: IssueChange[] }) {
  return (
    <ul className="sela-rows">
      {changes.map((c) => (
        <li key={c.issueKey} className="sela-row">
          <span className="sela-num sela-row__key">{c.issueKey}</span>
          <span className="sela-row__title sela-row__name">{issueName(view, c.issueKey)}</span>
          <span className="sela-row__move">
            <span className="sela-muted">{releaseNames(view, c.from)}</span>
            <span aria-label="to"> → </span>
            <span className={c.to.includes(view.baseline.laterRelease.id) ? 'is-later' : 'is-stage'}>{releaseNames(view, c.to)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One line per material change, in plain words. */
export function describeChange(view: ProviderRequestView, c: MaterialChange): string {
  const issue = /issues\[([^\]]+)\]/.exec(c.path)?.[1];
  const skill = /remainingHours\[([^\]]+)\]/.exec(c.path)?.[1];
  const who = issue ? `${issueName(view, issue)} (${issue})` : null;
  if (who && skill) return `${who}: ${skill} hours left ${String(c.expected)} h → ${String(c.actual)} h`;
  if (who && c.kind === 'releaseMembership') return `${who}: release changed in Jira`;
  if (who && c.kind === 'schedule') return `${who}: daily plan changed`;
  if (who) return `${who}: ${c.kind} changed`;
  return `${c.path}: changed`;
}

function staleChanges(view: ProviderRequestView, rev: OfferRevision, option: OfferOption): MaterialChange[] {
  const recorded = (view as ConsentView).consentAudit?.materialChanges.filter((m) => m.revisionIds.includes(rev.revisionId)).at(-1)?.changes;
  return recorded?.length ? recorded : findMaterialChanges(view, rev.revisionId, option.optionId, null);
}

/** Hours the accepted plan misses on its own decision day with today's numbers. */
function gapNow(view: ProviderRequestView, rev: OfferRevision, option: OfferOption): Record<string, number> | null {
  const plan = view.capacityPlan;
  if (!plan?.workingDays?.includes(rev.decisionDay)) return null;
  try {
    const purchased = Object.fromEntries(Object.entries(option.remainingDeficit).filter((e): e is [string, number] => e[1] !== null));
    const r = checkPlan(solverInputFor(view, plan.providerLocks), { deferred: deferredIssues(view, option), purchased }, rev.decisionDay);
    return r.valid ? null : r.gap;
  } catch {
    return null;
  }
}

function Check({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <div className={`sela-check ${ok ? 'is-ok' : 'is-bad'}`}>
      <span className="sela-check__mark"><span className={`sela-dot ${ok ? 'sela-dot--success' : 'sela-dot--warning'}`} aria-hidden="true" /></span>
      <span className="sela-check__text">
        <span className="sela-check__title">{title}</span>
        <span className="sela-meta">{detail}</span>
      </span>
    </div>
  );
}

/**
 * Set when the provider confirms on this page, so the result that follows plays its
 * check timeline in order (applying, checking, verified) instead of appearing done.
 * A result opened later (a reload) shows its state at once.
 */
let playNextResult = false;

function ConfirmForm({ rev, option }: { rev: OfferRevision; option: OfferOption }) {
  const { view, client, sample, navigate, call, reload, busy, actionError, clearError } = useProviderApp();
  const [staffed, setStaffed] = useState(false);
  const tz = view.baseline.timeZone;
  const skills = view.capacityPlan?.skills ?? Object.keys(option.remainingDeficit);
  const buy = skills.filter((s) => (option.remainingDeficit[s] ?? 0) > 0).map((s) => `${option.remainingDeficit[s]} extra ${s}`);
  const needsStaffing = buy.length > 0;
  const changes = findMaterialChanges(view, rev.revisionId, option.optionId, null);
  const unchanged = changes.length === 0;
  const valid = !rev.validUntil || Date.parse(rev.validUntil) > Date.parse(client.now());
  const name = view.request.clientDisplayName;
  const canConfirm = unchanged && valid && (!needsStaffing || staffed) && !busy;

  const confirm = async () => {
    const ids = { requestId: view.request.id, revisionId: rev.revisionId, optionId: option.optionId };
    if (needsStaffing && !(await call('provider.confirmStaffing', ids))) return;
    if (!(await call('provider.confirmOption', { ...ids, expectedRevisionState: 'Accepted' }))) {
      await reload();
      return;
    }
    playNextResult = true;
    await call('provider.applyChangeSet', { ...ids, operationId: `OP-${rev.revisionId}-${option.optionId}` });
    await reload();
  };

  return (
    <Page
      screen="confirm"
      breadcrumb={breadcrumb(view, requestedName(view))}
      title={`Confirm ${option.label} for ${name}`}
      status={<span className="sela-pill sela-pill--stage">{name} accepted</span>}
      sub={`Revision ${rev.version} · ${option.label}`}
      sample={sample}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice message={actionError} onDismiss={clearError} />
      <div className="sela-split">
        <Card flush title="Changes Sela will make in Jira" meta={`Fix version · ${option.issueChanges.length} issues`} className="sela-split__main">
          <ChangeRows view={view} changes={option.issueChanges} />
        </Card>
        {/* Mobbin: Deel request changes (numbered steps inside the card for the confirm inputs) */}
        <Card as="aside" title="Before you confirm" className="sela-split__side">
          <ol className="sela-form-steps">
            <li>
              <Check ok={unchanged} title={unchanged ? 'Release unchanged since the offer' : 'Release changed since the offer'} detail={`Read ${formatDateTime(client.now(), tz)}`} />
            </li>
            <li>
              <Check ok={valid} title={valid ? 'Offer still valid' : 'Offer expired'} detail={rev.validUntil ? `Until ${formatWeekdayDate(dateInZone(rev.validUntil, tz))}, end of day` : 'No expiry set'} />
            </li>
            {needsStaffing && (
              <li>
                <label className="sela-choice sela-choice--check">
                  <input type="checkbox" checked={staffed} onChange={(e) => setStaffed(e.target.checked)} />
                  <span className="sela-check__text">
                    <span className="sela-check__title">I have {listText(buy)} hours lined up</span>
                    <span className="sela-meta">{option.label} buys them. Sela can't check staffing for you.</span>
                  </span>
                </label>
              </li>
            )}
          </ol>
          <span className="sela-meta">If the release changes before you confirm, this offer goes stale and {name} is asked again.</span>
          <div className="sela-actions">
            {/* Irreversible: writes to Jira. Hold to confirm, or confirm in two steps. */}
            <HoldToConfirm
              onConfirm={confirm}
              disabled={!canConfirm}
              prompt={`Apply ${option.issueChanges.length} changes to Jira now? Sela can't undo them for you.`}
              confirmLabel="Yes, apply to Jira"
              disabledHint={
                busy ? 'Working'
                  : !unchanged ? 'The release changed since the offer'
                  : !valid ? 'The offer has expired'
                  : needsStaffing && !staffed ? `Tick "${listText(buy)} hours lined up" to confirm`
                  : 'Not available yet'
              }
            >
              Confirm and apply
            </HoldToConfirm>
            <Button onClick={() => navigate('overview')}>Not now</Button>
          </div>
        </Card>
      </div>
      {client.sample && (
        <Card title="Simulate a Jira edit" meta="Sample only">
          <p className="sela-muted">See what happens when someone changes an estimate in Jira after {name} accepted.</p>
          <div className="sela-actions">
            <Button
              onClick={async () => {
                const key = view.capacityPlan?.providerLocks[0] ?? view.capacityPlan?.issues[0]?.issueKey;
                const effort = view.capacityPlan?.issues.find((i) => i.issueKey === key);
                const skill = view.capacityPlan?.skills[0];
                if (!key || !effort || !skill) return;
                client.sample!.editEstimate(key, skill, (effort.remainingHours[skill] ?? 0) + 4);
                await reload();
              }}
            >
              Add 4 h to the {view.capacityPlan?.providerLocks[0] ? issueName(view, view.capacityPlan.providerLocks[0]) : 'first'} estimate
            </Button>
          </div>
        </Card>
      )}
    </Page>
  );
}

function Stale({ rev, option }: { rev: OfferRevision; option: OfferOption }) {
  const { view, sample, navigate, restartWhatIf, setPending } = useProviderApp();
  const changes = staleChanges(view, rev, option);
  const gap = gapNow(view, rev, option);
  const short = gap ? Object.entries(gap).filter(([, h]) => h > 0).map(([s, h]) => `${h} ${s}`) : [];
  const name = view.request.clientDisplayName;
  const acceptedAt = view.consents.filter((c) => c.revisionId === rev.revisionId && c.action === 'accept').at(-1)?.at;
  return (
    <Page
      screen="confirm"
      breadcrumb={breadcrumb(view, requestedName(view))}
      title={`${option.label} is out of date`}
      status={<span className="sela-pill sela-pill--warning">Out of date</span>}
      sub={`Revision ${rev.version} · Jira changed after ${name} accepted`}
      sample={sample}
      onNavigate={navigate}
    >
      <div className="sela-split">
        <Card title="What changed in Jira" className="sela-split__main">
          <ul className="sela-changes">
            {changes.map((c) => <li key={c.path}>{describeChange(view, c)}</li>)}
          </ul>
          <p>
            {short.length ? <>{option.label} no longer covers the work: it is now <span className="sela-tnum">{listText(short)}</span> hours short. </> : null}
            Sela won't apply an offer that no longer matches Jira, so nothing was changed in Jira.
          </p>
        </Card>
        <Card as="aside" title="Before you confirm" className="sela-split__side">
          {/* Mobbin: Airbnb data request summary (vertical check timeline with timestamps) */}
          <Timeline
            label="Offer progress"
            items={[
              { key: 'accepted', title: `${name} accepted ${option.label}`, time: acceptedAt ? formatDateTime(acceptedAt, view.baseline.timeZone) : undefined, state: 'done' },
              { key: 'jira', title: 'Release changed since the offer', detail: 'Confirm is blocked', state: 'blocked' },
              { key: 'confirm', title: 'Search again and publish a new offer', state: 'todo' },
            ]}
          />
          <Notice>{name} sees this offer as out of date and can't accept it again. Her protected features carry over to the next search.</Notice>
          <div className="sela-actions">
            <Button
              variant="primary"
              onClick={() => {
                setPending(null);
                restartWhatIf();
                navigate('whatif');
              }}
            >
              Search again from now
            </Button>
            <Button disabled>Confirm and apply</Button>
          </div>
        </Card>
      </div>
    </Page>
  );
}

/**
 * Peak-end hero of a verified execution, from the real data: the requested feature,
 * the release date (or the moved delivery), the protected features that stayed, the
 * client price, how many features moved and how many issues read back.
 */
function ResultHero({ view, option, checked, total }: { view: ProviderRequestView; option: OfferOption | undefined; checked: number; total: number }) {
  const ex = view.execution!;
  const rev = view.revisions.find((r) => r.revisionId === ex.revisionId);
  const deferred = new Set(option ? deferredIssues(view, option) : []);
  const locked = [...(rev?.modelInputs.providerLocks ?? view.capacityPlan?.providerLocks ?? []), ...clientLockedIssues(view).keys()];
  const kept = locked.filter((k) => !deferred.has(k)).map((k) => issueName(view, k));
  const date = option?.deliveryDate ?? view.baseline.targetDate;
  return (
    <VerifiedHero
      source={ex.mode === 'sample' ? 'Verified in sample' : 'Verified in Jira'}
      headline={`${requestedName(view)} is in.`}
      sub={verifiedSub(view.baseline.targetDate, date, kept)}
      stats={[
        moneyStat('charge', 'Extra charge', option?.customerPrice ?? null),
        { key: 'deferred', label: option && option.deferredDeliverableIds.length === 1 ? 'Feature deferred' : 'Features deferred', value: option?.deferredDeliverableIds.length ?? null },
        { key: 'verified', label: 'Issues verified', value: checked, format: (n) => `${n}/${total}` },
      ]}
    />
  );
}

function Result() {
  const { view, sample, navigate } = useProviderApp();
  const ex = view.execution!;
  const rev = view.revisions.find((r) => r.revisionId === ex.revisionId);
  const option = rev?.options.find((o) => o.optionId === ex.optionId);
  const label = option?.label ?? 'The option';
  const tz = view.baseline.timeZone;
  const checked = ex.observed.filter((o) => o.matches === true).length;
  const total = ex.expectedChanges.length;
  const lastResult = new Map(ex.attempts.at(-1)?.results.map((r) => [r.issueKey, r]) ?? []);
  const name = view.request.clientDisplayName;
  const verifiedNow = ex.state === 'Verified';
  const partial = ['Partial', 'Failed', 'Unknown', 'Reconciling'].includes(ex.state);
  const readAt = ex.observed.at(-1)?.readAt;
  const confirmedAt = view.consents.filter((c) => c.revisionId === ex.revisionId && c.action === 'confirm').at(-1)?.at;
  const firstWrite = ex.attempts[0]?.startedAt;
  const saved = new Set(ex.attempts.flatMap((a) => a.results.filter((r) => r.outcome === 'saved' || r.outcome === 'skipped_verified').map((r) => r.issueKey))).size;
  const applying = ex.state === 'Pending' || ex.state === 'Applying';
  const target: TimelineItem[] = [
    { key: 'confirm', title: 'You confirmed', time: confirmedAt ? formatDateTime(confirmedAt, tz) : undefined, state: 'done' },
    {
      key: 'apply',
      title: 'Applying changes in Jira',
      time: firstWrite ? formatDateTime(firstWrite, tz) : undefined,
      detail: `${saved} of ${total} saved`,
      state: applying ? 'current' : partial && saved < total ? 'blocked' : 'done',
    },
    {
      key: 'check',
      title: 'Checking against Jira',
      time: readAt ? formatDateTime(readAt, tz) : undefined,
      detail: `${checked} of ${total} read back and match`,
      state: verifiedNow || checked === total ? 'done' : applying ? 'todo' : partial ? 'blocked' : 'current',
    },
    {
      key: 'verified',
      title: 'Verified',
      detail: verifiedNow ? `${view.baseline.sourceRelease.name} now includes ${requestedName(view)}` : 'Only once every change is read back',
      state: verifiedNow ? 'done' : 'todo',
    },
  ];
  // Right after you confirm, the steps complete in order (applying, checking,
  // verified); "applied and checked" shows only once the last step is reached.
  const [from] = useState<ProgressState[] | null>(() => (playNextResult ? ['done', 'current', 'todo', 'todo'] : null));
  useEffect(() => {
    playNextResult = false;
  }, []);
  const shown = useStepProgress(target.map((s) => s.state as ProgressState), { from });
  const steps = target.map((s, i) => ({ ...s, state: shown[i], detail: s.key === 'verified' && shown[i] !== 'done' ? 'Only once every change is read back' : s.detail }));
  const settled = shown.every((s, i) => s === target[i].state);
  const checking = !settled && target[2].state === 'done' && shown[2] !== 'done';
  const verified = verifiedNow && settled;
  const shownChecked = checking ? 0 : checked;
  const title = verified ? `${label} is applied and checked` : partial ? `${label} is partly applied` : `Applying ${label}`;
  const pill = verified ? 'sela-pill--success' : partial ? 'sela-pill--warning' : 'sela-pill--stage';
  return (
    <Page
      screen="confirm"
      breadcrumb={breadcrumb(view, requestedName(view))}
      title={title}
      status={<span className={`sela-pill ${pill}`}>{verified ? 'Done' : partial ? 'Needs you' : 'Applying'}</span>}
      sub={<>{readAt ? `Checked ${formatDateTime(readAt, tz)} · ` : null}<CountUp value={shownChecked} /> of {total} read back</>}
      sample={sample}
      onNavigate={navigate}
      done={verified}
    >
      {/* Peak-end: only once verified and the timeline has reached its last step. */}
      {verified && <ResultHero view={view} option={option} checked={checked} total={total} />}
      <div className="sela-split">
        <Card flush title="Changes in Jira" meta={<><CountUp value={shownChecked} /> of {total} checked</>} className="sela-split__main">
          <ul className="sela-rows">
            {ex.expectedChanges.map((c) => {
              const obs = ex.observed.find((o) => o.issueKey === c.issueKey);
              const res = lastResult.get(c.issueKey);
              const ok = obs?.matches === true;
              return (
                <li key={c.issueKey} className="sela-row">
                  <span className="sela-num sela-row__key">{c.issueKey}</span>
                  <span className="sela-row__title sela-row__name">{issueName(view, c.issueKey)}</span>
                  <span className="sela-row__move">→ {releaseNames(view, c.to)}</span>
                  <span className="sela-row__status">
                    {checking && ok ? (
                      <><span className="sela-dot sela-dot--stage" aria-hidden="true" />Saved, checking</>
                    ) : (
                      <>
                        <span className={`sela-dot ${ok ? 'sela-dot--success' : 'sela-dot--warning'}`} aria-hidden="true" />
                        {ok ? 'Read back, matches' : obs?.matches === null ? 'Could not read back' : 'Not saved'}
                      </>
                    )}
                  </span>
                  {!ok && res?.message && <span className="sela-meta sela-row__full">{res.message}</span>}
                </li>
              );
            })}
          </ul>
        </Card>
        <Card as="aside" title={verified ? 'All changes read back' : partial ? 'Some changes are missing' : 'Working on it'} className="sela-split__side">
          <p>
            {verified
              ? `Every change was saved and read back from Jira. ${view.baseline.sourceRelease.name} now includes ${requestedName(view)}.`
              : partial
                ? 'Sela kept the changes that worked and will only retry the ones that are missing. It won\'t undo or repeat the others.'
                : 'Sela saves each change, then reads it back from Jira. Nothing counts as done until it is read back.'}
          </p>
          {/* Mobbin: Airbnb data request summary (received, preparing, ready as a vertical check timeline with timestamps) */}
          <Timeline label="Apply progress" items={steps} className="sela-timeline--live" />
          {!ex.staffingConfirmed && <Notice title="Staffing not confirmed">Bought hours are still outstanding, so this is not verified yet.</Notice>}
          <Notice>
            {verified ? `${name} sees "${requestedName(view)} is in the ${view.baseline.sourceRelease.name} launch".` : `${name} still sees "Updating your plan".`}
          </Notice>
        </Card>
      </div>
    </Page>
  );
}

export function Confirm() {
  const { view, sample, navigate } = useProviderApp();
  if (view.execution) return <Result />;
  const rev = currentRevision(view);
  const accepted = rev && view.consents.filter((c) => c.revisionId === rev.revisionId && c.action === 'accept').at(-1);
  const option = rev?.options.find((o) => o.optionId === accepted?.optionId);
  if (rev && option && rev.state === 'Stale') return <Stale rev={rev} option={option} />;
  if (rev && option && rev.state === 'Accepted') return <ConfirmForm rev={rev} option={option} />;
  return (
    <Page screen="confirm" breadcrumb={breadcrumb(view)} title="Nothing to confirm yet" sample={sample} onNavigate={navigate}>
      <Notice title={`${view.request.clientDisplayName} hasn't accepted an offer`}>
        Publish an offer first. When {view.request.clientDisplayName} accepts it, you confirm it here and Sela applies the changes in Jira.
      </Notice>
    </Page>
  );
}
