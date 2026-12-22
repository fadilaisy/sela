// P1 request overview, plus the empty (P1Empty), denied (PDenied) and load-error states.
import type { ReactNode } from 'react';
import { useId } from 'react';
import type { ProviderRequestView } from '../../../../src/shared/api.ts';
import type { IsoDate } from '../../../../src/shared/types.ts';
import { checkPlan } from '../../../../src/solver/solver.ts';
import { clientLockedIssues, currentRevision, deferredIssues, issueName, solverInputFor } from '../../../ui/data/model.ts';
import { formatDateTime, formatShortDate, formatWeekdayDate, listText } from '../../../ui/format.ts';
import { Button, Card, Notice, Timeline } from '../../../ui/primitives/index.ts';
import { useProviderApp } from '../App.tsx';
import { Page, type Screen } from '../shell.tsx';
import { breadcrumb, ErrorNotice, requestedName, RequestStatePill } from './common.tsx';

const SM01 = ['Submitted', 'Estimating', 'Negotiating', 'Agreed', 'Resolved'] as const;

/** Gap of the open offer when held fixed on today (A6), or null when it cannot be checked. */
export function openOfferGap(view: ProviderRequestView, today: IsoDate): Record<string, number> | null {
  const rev = currentRevision(view);
  const option = rev?.options[0];
  const plan = view.capacityPlan;
  if (!rev || !option || rev.state !== 'Published' || !plan?.workingDays?.includes(today) || today <= rev.decisionDay) return null;
  try {
    const purchased = Object.fromEntries(Object.entries(option.remainingDeficit).filter((e): e is [string, number] => e[1] !== null));
    const check = checkPlan(solverInputFor(view, plan.providerLocks), { deferred: deferredIssues(view, option), purchased }, today);
    return check.valid ? null : check.gap;
  } catch {
    return null;
  }
}

interface Todo {
  title: string;
  body?: ReactNode;
  action: { label: string; to: Screen } | null;
  tone?: 'warning';
}

/** The one thing the provider has to do next on this request, from SM01/SM02. */
function todoFor(view: ProviderRequestView, today: IsoDate): Todo {
  const rev = currentRevision(view);
  const name = view.request.clientDisplayName;
  const label = rev?.options[0]?.label;
  if (view.request.state === 'Resolved' || view.execution?.state === 'Verified') {
    return { title: 'Applied and checked', body: 'Every change was saved and read back from Jira.', action: { label: 'See the result', to: 'confirm' } };
  }
  if (!rev) {
    return {
      title: `Answer ${name}'s request`,
      body: 'Run a what-if to see what would have to move, then publish an offer.',
      action: { label: 'Open what-if', to: 'whatif' },
    };
  }
  const gap = openOfferGap(view, today);
  if (gap) {
    const short = Object.entries(gap).filter(([, h]) => h > 0).map(([s, h]) => `${h} ${s}`);
    return {
      tone: 'warning',
      title: `Your ${formatShortDate(rev.decisionDay)} offer no longer fits`,
      body: (
        <>
          It was priced for {formatShortDate(rev.decisionDay)}. Since {formatShortDate(today)} started it is{' '}
          <span className="sela-tnum">{listText(short)}</span> hours short. {name} has not answered it yet, so run a new search before she
          does.
        </>
      ),
      action: { label: 'Open what-if', to: 'whatif' },
    };
  }
  switch (rev.state) {
    case 'Published':
      return { title: `Offer ${rev.version} is waiting for ${name}.`, body: 'You can search again while you wait; a new offer replaces this one.', action: { label: 'Open offer', to: 'offer' } };
    case 'Accepted':
      return { title: `${name} accepted "${label}". Confirm it to apply the changes in Jira.`, action: { label: 'Review and confirm', to: 'confirm' } };
    case 'Countered':
      return { title: `${name} asked for a new offer.`, body: 'See what she wants kept, then search again with her locks.', action: { label: 'Open offer', to: 'offer' } };
    case 'Stale':
      return { tone: 'warning', title: `Offer ${rev.version} is out of date because Jira changed.`, action: { label: 'Open what-if', to: 'whatif' } };
    case 'Expired':
      return { title: `Offer ${rev.version} expired before ${name} answered.`, action: { label: 'Open what-if', to: 'whatif' } };
    case 'Confirmed':
      return { title: 'Confirmed. Applying the changes in Jira.', action: { label: 'See progress', to: 'confirm' } };
    default:
      return { title: `Offer ${rev.version}: ${rev.state}`, action: { label: 'Open what-if', to: 'whatif' } };
  }
}

// Mobbin: Contra review ("Review Alex's project" block with one ink action)
function TodoBlock() {
  const { view, today, navigate } = useProviderApp();
  const todo = todoFor(view, today);
  const id = useId();
  return (
    <section aria-labelledby={id} className={`sela-todo${todo.tone ? ` is-${todo.tone}` : ''}`}>
      <h3 id={id} className="sela-todo__title">{todo.title}</h3>
      {todo.body && <p className="sela-todo__body">{todo.body}</p>}
      {todo.action && (
        <div className="sela-todo__action">
          <Button variant="primary" onClick={() => navigate(todo.action!.to)}>{todo.action.label}</Button>
        </div>
      )}
    </section>
  );
}

const CONSENT_TEXT: Record<string, (name: string, label: string) => string> = {
  accept: (n, l) => `${n} accepted ${l}`,
  counter: (n) => `${n} asked for a new offer`,
  confirm: (_n, l) => `You confirmed ${l}`,
  withdraw: (n) => `${n} withdrew the request`,
};

// Mobbin: Contra review (activity list under the to-do block)
function Activity() {
  const { view } = useProviderApp();
  const tz = view.baseline.timeZone;
  const name = view.request.clientDisplayName;
  const label = (revisionId: string, optionId: string | null) =>
    view.revisions.find((r) => r.revisionId === revisionId)?.options.find((o) => o.optionId === optionId)?.label ?? 'the offer';
  const events = [
    { key: 'request', at: view.request.createdAt, text: `${name} sent the request` },
    ...view.revisions.filter((r) => r.publishedAt).map((r) => ({ key: r.revisionId, at: r.publishedAt!, text: `You published offer ${r.version}${r.options[0] ? ` · ${r.options[0].label}` : ''}` })),
    ...view.consents.map((c) => ({ key: c.id, at: c.at, text: (CONSENT_TEXT[c.action] ?? ((n: string) => `${n}: ${c.action}`))(c.role === 'client' ? name : 'You', label(c.revisionId, c.optionId)) })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const id = useId();
  return (
    <section aria-labelledby={id} className="sela-stack sela-stack--tight">
      <h3 id={id} className="sela-card__title">Activity</h3>
      <ol className="sela-activity">
        {events.map((e) => (
          <li key={e.key}>
            <span className="sela-activity__dot" aria-hidden="true" />
            <span className="sela-activity__text">
              <span>{e.text}</span>
              <span className="sela-meta">{formatDateTime(e.at, tz)}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Mobbin: GitLab issue sidebar (label/value property rows)
function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sela-prop">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Overview() {
  const { view, sample, navigate, actionError, clearError, openImport } = useProviderApp();
  const { baseline, request, capacityPlan: plan } = view;
  const days = plan?.workingDays;
  const locks = new Set([...(plan?.providerLocks ?? []), ...clientLockedIssues(view).keys()]);
  const clientLocks = clientLockedIssues(view);
  const features = (plan?.issues ?? []).map((e) => ({ key: e.issueKey, name: issueName(view, e.issueKey), hours: e.remainingHours }));
  const skills = plan?.skills ?? [];
  const totals = skills.map((s) => features.reduce((a, f) => a + (f.hours[s] ?? 0), 0));
  const max = Math.max(1, ...features.flatMap((f) => skills.map((s) => f.hours[s] ?? 0)));
  const stateIndex = SM01.indexOf(request.state as (typeof SM01)[number]);
  const subParts = [baseline.sourceRelease.name, 'fixed price'];
  if (days?.length) subParts.push(`${days.length} working days from ${formatShortDate(days[0])}`);
  const keptNames = [...clientLocks.keys()].map((k) => issueName(view, k));

  return (
    <Page
      screen="overview"
      breadcrumb={breadcrumb(view, 'Change requests')}
      title="Change requests"
      sub={subParts.join(' · ')}
      sample={sample}
      onNavigate={navigate}
      actions={openImport ? <Button onClick={openImport}>Import release</Button> : undefined}
    >
      <ErrorNotice message={actionError} onDismiss={clearError} />
      <div className="sela-split">
        <Card className="sela-split__main" title={requestedName(view)} meta={<RequestStatePill state={request.state} />}>
          <span className="sela-muted">
            From {request.clientDisplayName} · received {formatDateTime(request.createdAt, baseline.timeZone)}
            {request.desiredDate && ` · wanted by ${formatShortDate(request.desiredDate)}`}
          </span>
          <blockquote className="sela-quote">“{request.desiredOutcome}”</blockquote>
          <TodoBlock />
          <Activity />
        </Card>
        <div className="sela-split__side sela-stack">
          {/* Mobbin: Contra review (pre-launch checklist in the right rail) */}
          <Card as="aside" title="Progress">
            <Timeline
              label="Request progress"
              items={SM01.map((s, i) => ({ key: s, title: s, state: i < stateIndex ? 'done' : i === stateIndex ? 'current' : 'todo' }))}
            />
          </Card>
          <Card as="aside" title="Details">
            <dl className="sela-props">
              <Property label="Client">{request.clientDisplayName}</Property>
              <Property label="Wanted by">{request.desiredDate ? formatWeekdayDate(request.desiredDate) : 'No date given'}</Property>
              <Property label="Kept for the client">{keptNames.length ? listText(keptNames) : 'Nothing'}</Property>
              <Property label="Release">{baseline.sourceRelease.name} · {formatWeekdayDate(baseline.targetDate)}</Property>
              <Property label="Working days">{days?.length ? `${days.length} from ${formatShortDate(days[0])}` : 'No calendar yet'}</Property>
              <Property label="Hours left">{skills.length ? <span className="sela-tnum">{totals.join(' / ')} h · {skills.join(' / ')}</span> : 'No capacity plan yet'}</Property>
              <Property label="Later release">
                {baseline.laterRelease.name} · {baseline.laterRelease.releaseDate ? formatWeekdayDate(baseline.laterRelease.releaseDate) : 'No date yet'}
              </Property>
            </dl>
          </Card>
          <Card as="aside" title="Hours left per feature" meta={skills.join(' / ')}>
            {plan ? (
              <>
                <ul className="sela-bars">
                  {features.map((f) => (
                    <li key={f.key}>
                      <div className="sela-bars__label">
                        <span>
                          {f.name}
                          {clientLocks.has(f.key) ? <span className="sela-pill sela-pill--stage">Kept for {request.clientDisplayName}</span>
                            : locks.has(f.key) ? <span className="sela-pill">Protected</span> : null}
                        </span>
                        <span className="sela-num">{skills.map((s) => f.hours[s] ?? '?').join(' / ')}</span>
                      </div>
                      <div className="sela-bars__track" aria-hidden="true">
                        {skills.map((s, i) => (
                          <span key={s} className={`sela-bars__fill sela-bars__fill--${i}`} style={{ width: `${((f.hours[s] ?? 0) / max) * 100}%` }} />
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="sela-legend">
                  {skills.map((s, i) => (
                    <span key={s}><span className={`sela-legend__swatch sela-bars__fill--${i}`} aria-hidden="true" />{s}</span>
                  ))}
                </div>
              </>
            ) : (
              <Notice title="No capacity plan yet">Sela needs hours left per feature before it can forecast. Import or enter them first.</Notice>
            )}
          </Card>
        </div>
      </div>
    </Page>
  );
}

export function EmptyState({ sample, onTrySample, onImport }: { sample: boolean; onTrySample: () => void; onImport?: (() => void) | null }) {
  return (
    <Page screen="overview" breadcrumb="Sela / Change requests" title="Change requests" sample={sample} showStepper={false}>
      <Card title="No change requests yet" className="sela-empty">
        <p>
          When a client asks for a change in the project portal, it lands here. Sela then shows what it would move in the release before you
          answer.
        </p>
        <div className="sela-actions">
          <Button variant="primary" onClick={onTrySample}>Try it with sample data</Button>
          {onImport && <Button onClick={onImport}>Import a release</Button>}
        </div>
        <span className="sela-meta">Sample data lives apart from your project. It never writes to Jira.</span>
      </Card>
    </Page>
  );
}

export function DeniedState({ sample, message, onImport, onRetry }: {
  sample: boolean;
  message: string;
  onImport?: (() => void) | null;
  onRetry: () => void;
}) {
  return (
    <Page screen="overview" breadcrumb="Sela" title="You can't open Sela in this project" sample={sample} showStepper={false}>
      <Notice tone="danger" title="Access denied" live>{message}</Notice>
      <Card>
        <p>Live provider actions require both Browse Projects and Administer Projects in this project.</p>
        <div className="sela-actions">
          <Button onClick={onRetry}>Check access again</Button>
          {onImport && <Button onClick={onImport}>Import a release</Button>}
        </div>
        {onImport && <p className="sela-meta">Release import checks your Jira permissions separately. You can also switch to the isolated Atlas sample there.</p>}
      </Card>
    </Page>
  );
}

export function LoadError({ sample, message, onRetry }: { sample: boolean; message: string; onRetry: () => void }) {
  return (
    <Page screen="overview" breadcrumb="Sela" title="Sela couldn't load this request" sample={sample} showStepper={false}>
      <Notice tone="warning" title="Nothing was changed" action={<Button onClick={onRetry}>Try again</Button>}>
        {message}
      </Notice>
    </Page>
  );
}
