// P1 request overview, plus the empty (P1Empty), denied (PDenied) and load-error states.
import type { ProviderRequestView } from '../../../../src/shared/api.ts';
import type { IsoDate } from '../../../../src/shared/types.ts';
import { checkPlan } from '../../../../src/solver/solver.ts';
import { clientLockedIssues, currentRevision, deferredIssues, issueName, solverInputFor } from '../../../ui/data/model.ts';
import { formatDateTime, formatShortDate, formatWeekdayDate, listText } from '../../../ui/format.ts';
import { Button, Card, Notice } from '../../../ui/primitives/index.ts';
import { useProviderApp } from '../App.tsx';
import { Page } from '../shell.tsx';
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

function OfferStatus() {
  const { view, today, navigate } = useProviderApp();
  const rev = currentRevision(view);
  const name = rev?.options[0]?.label;
  if (view.request.state === 'Resolved' || view.execution?.state === 'Verified') {
    return <Notice tone="success" title="Applied and checked">Every change was saved and read back from Jira.</Notice>;
  }
  if (!rev) {
    return (
      <Notice title="No offer yet" action={<Button onClick={() => navigate('whatif')}>Open what-if</Button>}>
        Run a what-if to see what would have to move, then publish an offer.
      </Notice>
    );
  }
  const gap = openOfferGap(view, today);
  if (gap) {
    const short = Object.entries(gap).filter(([, h]) => h > 0).map(([s, h]) => `${h} ${s}`);
    return (
      <Notice tone="warning" title={`Your ${formatShortDate(rev.decisionDay)} offer no longer fits`}>
        It was priced for {formatShortDate(rev.decisionDay)}. Since {formatShortDate(today)} started it is{' '}
        <span className="sela-tnum">{listText(short)}</span> hours short. {view.request.clientDisplayName} has not answered it yet, so run a new
        search before she does.
      </Notice>
    );
  }
  const text: Partial<Record<typeof rev.state, string>> = {
    Published: `Offer ${rev.version} is waiting for ${view.request.clientDisplayName}.`,
    Accepted: `${view.request.clientDisplayName} accepted "${name}". Confirm it to apply the changes in Jira.`,
    Countered: `${view.request.clientDisplayName} asked for a new offer.`,
    Stale: `Offer ${rev.version} is out of date because Jira changed.`,
    Expired: `Offer ${rev.version} expired before ${view.request.clientDisplayName} answered.`,
    Confirmed: 'Confirmed. Applying the changes in Jira.',
  };
  const target = rev.state === 'Accepted' || rev.state === 'Confirmed' ? 'confirm' : rev.state === 'Published' || rev.state === 'Countered' ? 'offer' : 'whatif';
  return (
    <Notice title={text[rev.state] ?? `Offer ${rev.version}: ${rev.state}`} action={<Button onClick={() => navigate(target)}>Open</Button>} />
  );
}

export function Overview() {
  const { view, sample, navigate, actionError, clearError } = useProviderApp();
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

  return (
    <Page
      screen="overview"
      breadcrumb={breadcrumb(view, 'Change requests')}
      title="Change requests"
      sub={subParts.join(' · ')}
      sample={sample}
      onNavigate={navigate}
    >
      <ErrorNotice message={actionError} onDismiss={clearError} />
      <div className="sela-split">
        <Card className="sela-split__main" title={requestedName(view)} meta={<RequestStatePill state={request.state} />}>
          <div className="sela-request-head">
            <span className="sela-muted">
              From {request.clientDisplayName} · received {formatDateTime(request.createdAt, baseline.timeZone)}
              {request.desiredDate && ` · wanted by ${formatShortDate(request.desiredDate)}`}
            </span>
            <Button variant="primary" onClick={() => navigate('whatif')}>Open what-if</Button>
          </div>
          <blockquote className="sela-quote">“{request.desiredOutcome}”</blockquote>
          <ol aria-label="Request progress" className="sela-track">
            {SM01.map((s, i) => (
              <li key={s} aria-current={i === stateIndex ? 'step' : undefined} className={i < stateIndex ? 'is-done' : i === stateIndex ? 'is-current' : ''}>
                <span className="sela-track__bar" aria-hidden="true" />
                <span>{s}</span>
              </li>
            ))}
          </ol>
          <OfferStatus />
        </Card>
        <Card as="aside" className="sela-split__side" title={baseline.sourceRelease.name} meta={skills.length ? `${totals.join(' / ')} h left` : undefined}>
          {plan ? (
            <>
              <span className="sela-meta">Hours left per feature · {skills.join(' / ')}</span>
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
              <div className="sela-later">
                <span>{baseline.laterRelease.name}</span>
                <span className="sela-meta">{baseline.laterRelease.releaseDate ? formatWeekdayDate(baseline.laterRelease.releaseDate) : 'No date yet'}</span>
              </div>
            </>
          ) : (
            <Notice title="No capacity plan yet">Sela needs hours left per feature before it can forecast. Import or enter them first.</Notice>
          )}
        </Card>
      </div>
    </Page>
  );
}

export function EmptyState({ sample, onTrySample }: { sample: boolean; onTrySample: () => void }) {
  return (
    <Page screen="overview" breadcrumb="Sela / Change requests" title="Change requests" sample={sample} showStepper={false}>
      <Card title="No change requests yet" className="sela-empty">
        <p>
          When a client asks for a change in the project portal, it lands here. Sela then shows what it would move in the release before you
          answer.
        </p>
        <div className="sela-actions">
          <Button variant="primary" onClick={onTrySample}>Try it with sample data</Button>
        </div>
        <span className="sela-meta">Sample data lives apart from your project. It never writes to Jira.</span>
      </Card>
    </Page>
  );
}

export function DeniedState({ sample }: { sample: boolean }) {
  return (
    <Page screen="overview" breadcrumb="Sela" title="You can't open Sela in this project" sample={sample} showStepper={false}>
      <Card>
        <p>
          Sela only shows change requests to people on the project team. Ask a project admin to add you, then reload this page.
        </p>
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
