// C1 request detail, with its states: no offer yet (C1Waiting), out of date or
// expired (C1Stale), withdrawn, and already answered. One centered card per state
// with the plan's milestones and the request below it.
import type { ReactNode } from 'react';
import { formatShortDate, listText } from '../../../ui/format.ts';
import { Button, Card, CrossFade, Money, Notice, Timeline } from '../../../ui/primitives/index.ts';
import { hasAccepted } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { headline, movesText } from '../text.ts';
import { ErrorNotice, OptionFacts, PlanSection, RequestSection, StatusPill, useReachable } from './common.tsx';

type Sections = { children: ReactNode };

function OfferCard({ children }: Sections) {
  const { view, navigate } = useClientApp();
  const offer = view.offer!;
  const first = offer.options[0];
  const many = offer.options.length > 1;
  const lowest = offer.options.reduce((a, o) => (o.customerPrice.minor < a.customerPrice.minor ? o : a), first);
  return (
    <Card className="sela-contract" title={`Offer ${offer.version}${many ? ` · ${offer.options.length} options` : ''}`}>
      <div className="sela-offer-price">
        <span className="sela-offer-price__amount"><Money value={(many ? lowest : first).customerPrice} animate /></span>
        <span className="sela-muted">{many ? 'added to your fixed price, for the lowest option' : 'added to your fixed price'}</span>
      </div>
      <OptionFacts offer={offer} option={first} showPrice={false} />
      <p className="sela-lead">
        {many
          ? `${headline(view)} can join the ${view.lastAgreed.releaseName} launch in ${offer.options.length} ways. Each one moves different features to a later release.`
          : `${headline(view)} joins the ${view.lastAgreed.releaseName} launch. To make room, the offer would ${movesText(first)}.`}
      </p>
      <div className="sela-actions">
        <Button variant="primary" onClick={() => navigate('compare')}>Compare with your current plan</Button>
      </div>
      {children}
    </Card>
  );
}

function WaitingCard({ children }: Sections) {
  const { view, note } = useClientApp();
  const countered = note === 'countered';
  return (
    <Card className="sela-contract" title={countered ? 'You asked for a new offer' : 'No offer yet'}>
      <p>
        {countered
          ? 'Your provider is searching again with your choices. The new offer shows up here with its price and delivery date.'
          : `Your provider is working out what adding this change would move in the ${view.lastAgreed.releaseName} launch. The offer shows up here with its price and delivery date.`}
      </p>
      <Timeline
        label="Where your request is"
        items={[
          { key: 'sent', title: 'Request sent', state: 'done' },
          { key: 'estimating', title: 'Provider is estimating', state: 'current' },
          { key: 'offer', title: 'Offer for you to review', state: 'todo' },
        ]}
      />
      {children}
    </Card>
  );
}

/** C1Stale: the offer stays readable, but it cannot be accepted or countered (T12). */
function BlockedOfferCard({ children }: Sections) {
  const { view, block, staleOffer } = useClientApp();
  const offer = view.offer ?? staleOffer!;
  const option = offer.options[0];
  const reasonId = 'sela-blocked-reason';
  const expired = block?.kind === 'expired';
  return (
    <Card className="sela-contract" title={expired ? 'This offer expired' : 'This offer is out of date'} meta={`Offer ${offer.version}`}>
      <Notice tone="warning" title={expired ? 'You can no longer answer this offer' : 'The schedule moved on'}>
        <span id={reasonId}>{block?.message}</span>
      </Notice>
      <OptionFacts offer={offer} option={option} expired />
      <p className="sela-muted">
        {headline(view, offer)} would have joined the {view.lastAgreed.releaseName} launch
        {option.deferred.length ? `, with ${listText(option.deferred.map((d) => d.name))} moving to the next release.` : '.'}
      </p>
      <div className="sela-actions">
        <Button variant="primary" disabled aria-describedby={reasonId}>Accept offer</Button>
        <Button disabled aria-describedby={reasonId}>Ask for a new offer</Button>
        <span className="sela-meta">Not available for an {expired ? 'expired' : 'out-of-date'} offer</span>
      </div>
      {children}
    </Card>
  );
}

function AnsweredCard({ children }: Sections) {
  const { view, navigate } = useClientApp();
  return (
    <Card className="sela-contract" title="You accepted this offer">
      <p>
        {view.status === 'Verified'
          ? 'The change is in your plan.'
          : 'Your provider confirms it separately before anything in your plan changes.'}
      </p>
      <div className="sela-actions">
        <Button variant="primary" onClick={() => navigate('result')}>See the result</Button>
      </div>
      {children}
    </Card>
  );
}

function WithdrawnCard({ children }: Sections) {
  const { view } = useClientApp();
  return (
    <Card className="sela-contract" title="You withdrew this request">
      <p>
        Your provider stopped working on it and any open offer closed. Your plan for the {view.lastAgreed.releaseName} launch stays as it
        was. You can send a new request at any time.
      </p>
      {children}
    </Card>
  );
}

export function RequestScreen() {
  const app = useClientApp();
  const { view, block, staleOffer, sample, navigate, busy } = app;
  const reachable = useReachable();
  const blocked = block && (block.kind === 'stale' || block.kind === 'expired') && !hasAccepted(view);
  const sections = (
    <>
      <PlanSection />
      <RequestSection />
    </>
  );
  let main;
  let kind: string;
  if (view.status === 'Withdrawn') [kind, main] = ['withdrawn', <WithdrawnCard>{sections}</WithdrawnCard>];
  else if (hasAccepted(view)) [kind, main] = ['answered', <AnsweredCard>{sections}</AnsweredCard>];
  else if (blocked && (view.offer || staleOffer)) [kind, main] = ['blocked', <BlockedOfferCard>{sections}</BlockedOfferCard>];
  else if (view.offer) [kind, main] = [`offer-${view.offer.revisionId}`, <OfferCard>{sections}</OfferCard>];
  else [kind, main] = ['waiting', <WaitingCard>{sections}</WaitingCard>];
  return (
    <ClientPage
      screen="request"
      stage={blocked ? 'offer' : 'request'}
      title={headline(view, view.offer ?? staleOffer)}
      status={<StatusPill view={view} block={block} />}
      sub={view.desiredDate ? `Change to ${view.lastAgreed.releaseName} · wanted by ${formatShortDate(view.desiredDate)}` : `Change to ${view.lastAgreed.releaseName}`}
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice />
      {/* Mobbin: Upwork contract waiting (centered single card: status pill by the title, big price, milestones) */}
      {/* The waiting card turns into the offer when it arrives (and an offer into its next state): a cross-fade in place. */}
      <CrossFade k={kind} className="sela-center">{main}</CrossFade>
    </ClientPage>
  );
}
