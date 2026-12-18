// P3: set the client's price and publish (with a preview of what the client sees),
// the waiting state after publishing, and the counter state (PCounter).
import { useId, useState } from 'react';
import type { OfferRevision } from '../../../../src/shared/types.ts';
import { clientLockedIssues, currentRevision, deferredIssues, issueName, latestCounter, moneyFromMajor } from '../../../ui/data/model.ts';
import { endOfDayIn, formatDateTime, formatMoney, formatShortDate, formatWeekdayDate, listText } from '../../../ui/format.ts';
import { Button, Card, Money, Notice } from '../../../ui/primitives/index.ts';
import { useProviderApp, type PendingOffer } from '../App.tsx';
import { Page } from '../shell.tsx';
import { breadcrumb, ErrorNotice, requestedName, RequestStatePill, revisionStateText } from './common.tsx';
import { ExpiryField, expiryError } from './ExpiryField.tsx';

/** Parses "1,250" or "1250.50" dollars to minor units; null when not a valid amount. */
export function parsePrice(text: string): number | null {
  const clean = text.replace(/[,\s$]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

function ClientPreview({ pending, priceMinor }: { pending: PendingOffer; priceMinor: number | null }) {
  const { view, validUntil } = useProviderApp();
  const plan = view.capacityPlan!;
  const currency = plan.currency;
  const moved = pending.plan.deferred.map((k) => issueName(view, k));
  const stays = plan.issues.map((i) => i.issueKey).filter((k) => !pending.plan.deferred.includes(k)).map((k) => issueName(view, k));
  const groups = [
    { label: 'Added to launch', items: [requestedName(view)], dot: 'sela-dot--stage' },
    { label: `Moves to ${view.baseline.laterRelease.name}`, items: moved, dot: 'sela-dot--warning' },
    { label: 'Stays in launch', items: stays, dot: '' },
  ].filter((g) => g.items.length);
  return (
    <Card title={`What ${view.request.clientDisplayName} will see in the portal`} className="sela-split__side">
      <div className="sela-preview">
        <div className="sela-preview__price">
          <span className="sela-meta">New offer for {requestedName(view)}</span>
          <span className="sela-preview__amount">{priceMinor === null ? 'Price not set' : formatMoney({ currency, minor: priceMinor })}</span>
          <span className="sela-meta">added to your fixed price</span>
        </div>
        <dl className="sela-facts">
          <div><dt>Delivered</dt><dd>{formatShortDate(view.baseline.targetDate)}</dd></div>
          <div><dt>Answer by</dt><dd>{validUntil ? formatShortDate(validUntil) : 'Not set'}</dd></div>
        </dl>
        <ul className="sela-groups">
          {groups.map((g) => (
            <li key={g.label}>
              <span className="sela-groups__label"><span className={`sela-dot ${g.dot}`} aria-hidden="true" />{g.label}</span>
              <span>{listText(g.items)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="sela-kept">
        <span className="sela-groups__label">Kept from {view.request.clientDisplayName}</span>
        <ul className="sela-chips">
          {['Hours and schedules', 'Rates and internal cost', 'Jira issue keys', 'Internal notes'].map((h) => <li key={h}>{h}</li>)}
        </ul>
      </div>
    </Card>
  );
}

function PublishForm({ pending }: { pending: PendingOffer }) {
  const { view, today, sample, navigate, validUntil, setValidUntil, call, reload, setPending, busy, actionError, clearError } = useProviderApp();
  const plan = view.capacityPlan!;
  const currency = plan.currency;
  const cost = moneyFromMajor(pending.plan.addedCost, currency);
  const [priceText, setPriceText] = useState(() => (cost ? String(cost.minor / 100) : ''));
  const priceId = useId();
  const priceMinor = parsePrice(priceText);
  const expiryProblem = expiryError(validUntil, today, view.baseline.targetDate);
  const open = currentRevision(view);
  const replaces = open && ['Published', 'Countered', 'Stale', 'Expired'].includes(open.state) ? open : null;
  const bought = plan.skills.filter((s) => pending.plan.shortfall[s] > 0).map((s) => `${pending.plan.shortfall[s]} ${s}`);
  const client = view.request.clientDisplayName;

  const publish = async () => {
    if (priceMinor === null || expiryProblem) return;
    const draft = await call('provider.saveDraft', {
      requestId: view.request.id,
      decisionDay: pending.decisionDay ?? plan.asOf,
      providerLocks: pending.inputs.locks,
      validUntil: validUntil ? endOfDayIn(validUntil, view.baseline.timeZone) : null,
      options: [{ label: pending.label, deferredIssueKeys: pending.plan.deferred, customerPrice: { currency, minor: priceMinor } }],
    });
    if (!draft) return;
    const published = await call('provider.publishRevision', { requestId: view.request.id, revisionId: draft.revisionId });
    if (!published) return;
    setPending(null);
    await reload();
  };

  return (
    <Page
      screen="offer"
      breadcrumb={breadcrumb(view)}
      title={`Publish ${pending.label} to ${client}`}
      sub={[
        pending.decisionDay ? `Forecast from ${formatWeekdayDate(pending.decisionDay)}` : "Today's snapshot",
        replaces ? `replaces the ${formatShortDate(replaces.decisionDay)} offer` : null,
      ].filter(Boolean).join(' · ')}
      sample={sample}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice message={actionError} onDismiss={clearError} />
      <div className="sela-split">
        <Card title="Set the offer" className="sela-split__main">
          <ol className="sela-form-steps">
            <li>
              <div className="sela-field">
                <label htmlFor={priceId} className="sela-field__label">{client}'s price</label>
                <div className="sela-money-input">
                  <span aria-hidden="true">$</span>
                  <input
                    id={priceId}
                    className="sela-input"
                    inputMode="decimal"
                    autoComplete="off"
                    value={priceText}
                    aria-invalid={priceText !== '' && priceMinor === null ? true : undefined}
                    aria-describedby={`${priceId}-hint`}
                    onChange={(e) => setPriceText(e.target.value)}
                  />
                </div>
                <span id={`${priceId}-hint`} className="sela-field__hint">
                  {cost === null
                    ? `Internal cost is hidden because a rate is missing. Set ${client}'s price from your own estimate.`
                    : bought.length
                      ? <>Your internal cost is <Money value={cost} inline /> for {listText(bought)} bought hours. {client} sees only this price.</>
                      : <>No extra internal cost. {client} sees only this price.</>}
                </span>
              </div>
            </li>
            <li>
              <ExpiryField value={validUntil} onChange={setValidUntil} min={today} max={view.baseline.targetDate} />
            </li>
          </ol>
          <dl className="sela-facts">
            <div><dt>Delivery date</dt><dd>{formatWeekdayDate(view.baseline.targetDate)}</dd></div>
            <div><dt>Forecast from</dt><dd>{pending.decisionDay ? formatWeekdayDate(pending.decisionDay) : 'Today'}</dd></div>
            <div><dt>Offer valid until</dt><dd>{validUntil ? `${formatWeekdayDate(validUntil)}, end of day` : 'Not set'}</dd></div>
          </dl>
          {replaces && (
            <Notice>
              Publishing withdraws the {formatShortDate(replaces.decisionDay)} offer. {client} sees it as replaced by this one.
            </Notice>
          )}
          <div className="sela-actions">
            <Button onClick={() => navigate('whatif')}>Back to what-if</Button>
            <Button variant="primary" onClick={publish} disabled={priceMinor === null || !!expiryProblem || busy}>
              Publish to {client}
            </Button>
            {(priceMinor === null || expiryProblem) && (
              <span className="sela-meta">{priceMinor === null ? 'Set a price to publish' : 'Fix the expiry to publish'}</span>
            )}
          </div>
        </Card>
        <ClientPreview pending={pending} priceMinor={priceMinor} />
      </div>
    </Page>
  );
}

function OfferHistory() {
  const { view } = useProviderApp();
  const tz = view.baseline.timeZone;
  return (
    <Card as="aside" title="Offer history" className="sela-split__side">
      <ul className="sela-history">
        {[...view.revisions].reverse().map((r: OfferRevision) => {
          const o = r.options[0];
          return (
            <li key={r.revisionId}>
              <span className="sela-history__text">
                <span className="sela-history__label">Revision {r.version} · {o?.label ?? 'No options'}</span>
                <span className="sela-meta">
                  {o?.customerPrice ? formatMoney(o.customerPrice) : 'No price'}
                  {r.publishedAt ? ` · published ${formatDateTime(r.publishedAt, tz)}` : ' · not published'}
                </span>
              </span>
              <span className="sela-pill">{revisionStateText(r.state, r.supersededBy)}</span>
            </li>
          );
        })}
        <li>
          <span className="sela-history__text">
            <span className="sela-history__label">Request</span>
            <span className="sela-meta">Received {formatDateTime(view.request.createdAt, tz)}</span>
          </span>
          <span className="sela-pill">{view.request.state}</span>
        </li>
      </ul>
    </Card>
  );
}

function Waiting({ revision }: { revision: OfferRevision }) {
  const { view, sample, navigate, client, call, reload, busy, actionError, clearError } = useProviderApp();
  const option = revision.options[0];
  const name = view.request.clientDisplayName;
  const tz = view.baseline.timeZone;
  const answer = async (kind: 'accept' | 'counter') => {
    if (kind === 'accept') {
      await call('client.acceptOption', { requestId: view.request.id, revisionId: revision.revisionId, optionId: option.optionId, expectedRevisionState: 'Published' });
      const v = await reload();
      if (v && currentRevision(v)?.state === 'Accepted') navigate('confirm');
    } else {
      const unlocked = view.baseline.deliverables.find((d) => d.issueKeys.some((k) => deferredIssues(view, option).includes(k)));
      await call('client.counter', {
        requestId: view.request.id,
        revisionId: revision.revisionId,
        preferences: {
          addLocks: unlocked ? [unlocked.id] : [],
          budget: null,
          laterDate: null,
          note: unlocked ? `Our support team uses ${unlocked.name} every day, so it needs to ship with the launch.` : null,
        },
      });
      await reload();
    }
  };
  return (
    <Page
      screen="offer"
      breadcrumb={breadcrumb(view)}
      title={`Offer sent to ${name}`}
      status={<span className="sela-pill sela-pill--stage">Waiting for {name}</span>}
      sub={`Revision ${revision.version} · ${option.label}${revision.publishedAt ? ` · published ${formatDateTime(revision.publishedAt, tz)}` : ''}`}
      sample={sample}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice message={actionError} onDismiss={clearError} />
      <div className="sela-split">
        <Card title="What you offered" className="sela-split__main">
          <dl className="sela-facts">
            <div><dt>{name}'s price</dt><dd><Money value={option.customerPrice} hiddenLabel="Not set" hiddenReason="No customer price" /></dd></div>
            <div><dt>Delivery date</dt><dd>{formatWeekdayDate(option.deliveryDate)}</dd></div>
            <div><dt>Forecast from</dt><dd>{formatWeekdayDate(revision.decisionDay)}</dd></div>
            <div><dt>Offer valid until</dt><dd>{revision.validUntil ? formatDateTime(revision.validUntil, tz) : 'No expiry set'}</dd></div>
          </dl>
          <ul className="sela-groups">
            <li>
              <span className="sela-groups__label">Moves to {view.baseline.laterRelease.name}</span>
              <span>{listText(deferredIssues(view, option).map((k) => issueName(view, k))) || 'Nothing'}</span>
            </li>
          </ul>
          <div className="sela-actions">
            <Button onClick={() => navigate('whatif')}>Search again</Button>
          </div>
        </Card>
        {client.sample ? (
          <Card as="aside" title={`Answer as ${name}`} meta="Sample only" className="sela-split__side">
            <p className="sela-muted">In a real project {name} answers in the portal. Here you can play her part.</p>
            <div className="sela-actions">
              <Button variant="primary" onClick={() => answer('accept')} disabled={busy}>{name} accepts {option.label}</Button>
              <Button onClick={() => answer('counter')} disabled={busy}>{name} asks for a new offer</Button>
            </div>
          </Card>
        ) : (
          <OfferHistory />
        )}
      </div>
    </Page>
  );
}

function Countered({ revision }: { revision: OfferRevision }) {
  const { view, sample, navigate, restartWhatIf, setPending } = useProviderApp();
  const counter = latestCounter(view);
  const name = view.request.clientDisplayName;
  const prefs = counter?.counter;
  const added = new Set(prefs?.addLocks ?? []);
  const keep = [...clientLockedIssues(view).keys(), ...(view.capacityPlan?.providerLocks ?? [])];
  const keepNames = [...new Set(keep)].map((k) => ({ key: k, name: issueName(view, k), isNew: view.baseline.deliverables.some((d) => added.has(d.id) && d.issueKeys.includes(k)) }));
  return (
    <Page
      screen="offer"
      breadcrumb={breadcrumb(view)}
      title={`${name} asked for a new offer`}
      status={<RequestStatePill state={view.request.state} />}
      sub={`${counter ? formatDateTime(counter.at, view.baseline.timeZone) : ''} · ${revision.options[0]?.label ?? 'The offer'} is closed and can't be accepted`}
      sample={sample}
      onNavigate={navigate}
    >
      <div className="sela-split">
        <Card title="What she wants" className="sela-split__main">
          <div className="sela-field">
            <span className="sela-field__label">Keep in the launch</span>
            <ul className="sela-chips">
              {keepNames.map((k) => <li key={k.key}>{k.name}{k.isNew && <span className="sela-meta"> · new</span>}</li>)}
            </ul>
          </div>
          {(prefs?.laterDate || prefs?.budget) && (
            <dl className="sela-facts">
              {prefs.laterDate && <div><dt>Later date is fine</dt><dd>{formatWeekdayDate(prefs.laterDate)}</dd></div>}
              {prefs.budget && <div><dt>Budget</dt><dd><Money value={prefs.budget} /></dd></div>}
            </dl>
          )}
          {prefs?.note && <blockquote className="sela-quote">“{prefs.note}”</blockquote>}
          <div className="sela-actions">
            <Button
              variant="primary"
              onClick={() => {
                setPending(null);
                restartWhatIf();
                navigate('whatif');
              }}
            >
              Open what-if with {name}'s locks
            </Button>
          </div>
        </Card>
        <OfferHistory />
      </div>
    </Page>
  );
}

export function Offer() {
  const { view, pending, sample, navigate } = useProviderApp();
  const rev = currentRevision(view);
  if (pending && view.capacityPlan) return <PublishForm pending={pending} />;
  if (rev?.state === 'Published') return <Waiting revision={rev} />;
  if (rev?.state === 'Countered') return <Countered revision={rev} />;
  return (
    <Page screen="offer" breadcrumb={breadcrumb(view)} title="No offer to publish" sample={sample} onNavigate={navigate}>
      <div className="sela-split">
        <Card title="Pick an option first" className="sela-split__main">
          <p>Choose an option in the what-if workspace, then come back here to set the price and publish it.</p>
          <div className="sela-actions">
            <Button variant="primary" onClick={() => navigate('whatif')}>Open what-if</Button>
          </div>
        </Card>
        {view.revisions.length > 0 && <OfferHistory />}
      </div>
    </Page>
  );
}
