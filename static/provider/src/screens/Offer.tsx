// P3: set the client's price and publish (with a preview of what the client sees),
// the waiting state after publishing, and the counter state (PCounter).
import { useId, useState } from 'react';
import type { ClientRequestView, ProviderRequestView } from '../../../../src/shared/api.ts';
import { toClientView } from '../../../../src/shared/redact.ts';
import type { IsoDateTime, OfferOption, OfferRevision } from '../../../../src/shared/types.ts';
import { clientLockedIssues, currentRevision, deferredIssues, deliverableForIssue, issueName, latestCounter, moneyFromMajor } from '../../../ui/data/model.ts';
import { OptionPlan, optionTags } from '../../../client/src/screens/OptionPlan.tsx';
import { headline as clientHeadline } from '../../../client/src/text.ts';
import { endOfDayIn, formatDateTime, formatMoney, formatShortDate, formatWeekdayDate, listText } from '../../../ui/format.ts';
import { Button, Card, CrossFade, HoldToConfirm, Money, Notice } from '../../../ui/primitives/index.ts';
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

/** The client view of this offer as if it were published now, built by the real redaction (toClientView). */
export function previewClientView(view: ProviderRequestView, pending: PendingOffer, priceMinor: number | null, validUntil: IsoDateTime | null, now: IsoDateTime): ClientRequestView {
  const plan = view.capacityPlan!;
  const requested = deliverableForIssue(view, plan.requested.issueKey)?.id;
  const option: OfferOption = {
    optionId: 'preview',
    label: pending.label,
    addedDeliverableIds: requested ? [requested] : [],
    deferredDeliverableIds: pending.plan.deferred.map((k) => deliverableForIssue(view, k)?.id).filter((x): x is string => !!x),
    issueChanges: [],
    recoveredHours: {},
    spareHoursUsed: {},
    remainingDeficit: {},
    addedCost: null,
    capacityOnly: false,
    scoped: false,
    customerPrice: priceMinor === null ? null : { currency: plan.currency, minor: priceMinor },
    deliveryDate: view.baseline.targetDate,
    assumptions: [],
    exceptions: [],
  };
  const rev: OfferRevision = {
    revisionId: 'preview',
    requestId: view.request.id,
    version: Math.max(0, ...view.revisions.map((r) => r.version)) + 1,
    state: 'Published',
    baselineId: view.baseline.id,
    baselineVersion: view.baseline.version,
    capacityPlanId: plan.id,
    decisionDay: pending.decisionDay ?? plan.asOf,
    modelInputs: plan,
    currency: plan.currency,
    options: [option],
    validUntil,
    createdAt: now,
    publishedAt: now,
    supersededBy: null,
    internalNotes: [],
  };
  return toClientView({
    ...view,
    request: { ...view.request, state: 'Negotiating', currentRevisionId: rev.revisionId },
    revisions: [...view.revisions, rev],
  });
}

// Mobbin: PayPal preview as customer (framed preview of exactly what the customer sees)
function ClientFrame({ cv }: { cv: ClientRequestView }) {
  const offer = cv.offer;
  const option = offer?.options[0];
  const protectedIds = new Set(cv.clientLocks.map((l) => l.deliverableId));
  return (
    <figure className="sela-frame" aria-label={`Preview of ${cv.clientDisplayName}'s portal`}>
      <div className="sela-frame__bar" aria-hidden="true">
        <span className="sela-frame__dots"><span /><span /><span /></span>
        <span className="sela-frame__url">Help center / My requests</span>
      </div>
      <div className="sela-frame__body">
        <div className="sela-frame__title">
          <span>{clientHeadline(cv)}</span>
          <span className="sela-pill sela-pill--stage">{offer ? 'Offer waiting for you' : 'With your provider'}</span>
        </div>
        {offer && option ? (
          <div className="sela-choice sela-choice--static">
            <OptionPlan view={cv} offer={offer} option={option} protectedIds={protectedIds} tags={optionTags(cv, offer, option, protectedIds)} />
          </div>
        ) : (
          <p className="sela-muted">{cv.clientDisplayName} sees no offer until it has a price.</p>
        )}
      </div>
    </figure>
  );
}

function KeptFromClient({ name }: { name: string }) {
  return (
    <div className="sela-kept">
      <span className="sela-groups__label">Kept from {name}</span>
      <ul className="sela-chips">
        {['Hours and schedules', 'Rates and internal cost', 'Jira issue keys', 'Internal notes'].map((h) => <li key={h}>{h}</li>)}
      </ul>
    </div>
  );
}

function PublishForm({ pending }: { pending: PendingOffer }) {
  const { view, today, sample, navigate, validUntil, setValidUntil, call, reload, setPending, busy, actionError, clearError, client: sela } = useProviderApp();
  const plan = view.capacityPlan!;
  const currency = plan.currency;
  const cost = moneyFromMajor(pending.plan.addedCost, currency);
  const [priceText, setPriceText] = useState(() => (cost ? String(cost.minor / 100) : ''));
  const priceId = useId();
  const priceMinor = parsePrice(priceText);
  const priceProblem = priceText.trim() !== '' && priceMinor === null ? 'Enter an amount in dollars, like 250 or 1,250.50.' : null;
  const expiryProblem = expiryError(validUntil, today, view.baseline.targetDate);
  const open = currentRevision(view);
  const replaces = open && ['Published', 'Countered', 'Stale', 'Expired'].includes(open.state) ? open : null;
  const bought = plan.skills.filter((s) => pending.plan.shortfall[s] > 0).map((s) => `${pending.plan.shortfall[s]} ${s}`);
  const client = view.request.clientDisplayName;
  const validIso = validUntil ? endOfDayIn(validUntil, view.baseline.timeZone) : null;
  const cv = previewClientView(view, pending, priceMinor, validIso, sela.now());

  const publish = async () => {
    if (priceMinor === null || expiryProblem) return;
    const draft = await call('provider.saveDraft', {
      requestId: view.request.id,
      decisionDay: pending.decisionDay ?? plan.asOf,
      providerLocks: pending.inputs.locks,
      validUntil: validIso,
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
        <div className="sela-split__main sela-stack">
          {/* Mobbin: PayPal preview as customer ("Here's what your customer will see" neutral banner) */}
          <Notice>Here's what {client} will see in the portal. Hours, rates, internal cost, Jira issue keys and notes stay with you.</Notice>
          <ClientFrame cv={cv} />
          <KeptFromClient name={client} />
        </div>
        {/* Mobbin: PayPal preview as customer (total and action in a side card); HubSpot quote review ("Quote expires" kept separate) */}
        <Card as="aside" title="Set the offer" className="sela-split__side">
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
                    aria-invalid={priceProblem ? true : undefined}
                    aria-describedby={`${priceId}-hint`}
                    onChange={(e) => setPriceText(e.target.value)}
                  />
                </div>
                {/* Checked on every keystroke: neutral while valid, danger colour only on an error. */}
                {priceProblem ? (
                  <span id={`${priceId}-hint`} className="sela-field__error sela-appear">{priceProblem}</span>
                ) : (
                  <span id={`${priceId}-hint`} className="sela-field__hint">
                    {cost === null
                      ? `Internal cost is hidden because a rate is missing. Set ${client}'s price from your own estimate.`
                      : bought.length
                        ? <>Your internal cost is <Money value={cost} inline /> for {listText(bought)} bought hours. {client} sees only this price.</>
                        : <>No extra internal cost. {client} sees only this price.</>}
                  </span>
                )}
              </div>
            </li>
            <li>
              <ExpiryField value={validUntil} onChange={setValidUntil} min={today} max={view.baseline.targetDate} />
            </li>
          </ol>
          <div className="sela-total">
            <span className="sela-total__label">{client} pays on top of the fixed price</span>
            <span className="sela-total__amount">
              {priceMinor === null ? 'Price not set' : <Money value={{ currency, minor: priceMinor }} animate />}
            </span>
          </div>
          <dl className="sela-quote-dates">
            <div><dt>Quote expires</dt><dd>{validUntil ? `${formatWeekdayDate(validUntil)}, end of day` : 'Not set'}</dd></div>
            <div><dt>Delivery date</dt><dd>{formatWeekdayDate(view.baseline.targetDate)}</dd></div>
            <div><dt>Forecast from</dt><dd>{pending.decisionDay ? formatWeekdayDate(pending.decisionDay) : 'Today'}</dd></div>
          </dl>
          {replaces && (
            <Notice>
              Publishing withdraws the {formatShortDate(replaces.decisionDay)} offer. {client} sees it as replaced by this one.
            </Notice>
          )}
          <div className="sela-actions sela-actions--stack">
            {/* Outward: Maya sees it at once. Hold to publish, or confirm in two steps. */}
            <HoldToConfirm
              onConfirm={publish}
              disabled={priceMinor === null || !!expiryProblem || busy}
              prompt={`Publish ${pending.label} to ${client} now? She sees it in the portal right away.`}
              confirmLabel={`Yes, publish to ${client}`}
              doneHint="Publishing"
              disabledHint={busy ? 'Working' : priceMinor === null ? 'Set a price to publish' : 'Fix the expiry to publish'}
            >
              Publish to {client}
            </HoldToConfirm>
            <Button variant="quiet" onClick={() => navigate('whatif')}>Back to what-if</Button>
          </div>
        </Card>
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
        <div className="sela-split__main sela-stack">
        <Card title="What you offered">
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
        <Notice>This is what {name} sees in the portal now.</Notice>
        <ClientFrame cv={toClientView(view)} />
        </div>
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
  const { view, pending } = useProviderApp();
  const rev = currentRevision(view);
  const kind = pending && view.capacityPlan ? 'publish' : rev?.state === 'Published' ? 'waiting' : rev?.state === 'Countered' ? 'countered' : 'none';
  // Publishing turns the form into "Offer sent"; Maya's counter turns that into
  // "asked for a new offer". Each swap cross-fades in place.
  return (
    <CrossFade k={kind}>
      <OfferBody />
    </CrossFade>
  );
}

function OfferBody() {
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
