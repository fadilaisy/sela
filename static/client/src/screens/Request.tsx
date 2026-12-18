// C1 request detail, with its states: no offer yet (C1Waiting), out of date or
// expired (C1Stale), withdrawn, and already answered.
import { formatShortDate, listText } from '../../../ui/format.ts';
import { Button, Card, Money, Notice } from '../../../ui/primitives/index.ts';
import { hasAccepted } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { headline, movesText } from '../text.ts';
import { CurrentPlanCard, ErrorNotice, OptionFacts, RequestAside, StatusPill, useReachable } from './common.tsx';

function OfferCard() {
  const { view, navigate } = useClientApp();
  const offer = view.offer!;
  const first = offer.options[0];
  const many = offer.options.length > 1;
  const lowest = offer.options.reduce((a, o) => (o.customerPrice.minor < a.customerPrice.minor ? o : a), first);
  return (
    <Card title={`Offer ${offer.version}${many ? ` · ${offer.options.length} options` : ''}`}>
      <div className="sela-offer-head">
        <div className="sela-offer-price">
          <span className="sela-offer-price__amount"><Money value={(many ? lowest : first).customerPrice} /></span>
          <span className="sela-muted">{many ? 'added to your fixed price, for the lowest option' : 'added to your fixed price'}</span>
        </div>
        <OptionFacts offer={offer} option={first} showPrice={false} />
      </div>
      <p className="sela-lead">
        {many
          ? `${headline(view)} can join the ${view.lastAgreed.releaseName} launch in ${offer.options.length} ways. Each one moves different features to a later release.`
          : `${headline(view)} joins the ${view.lastAgreed.releaseName} launch. To make room, the offer would ${movesText(first)}.`}
      </p>
      <div className="sela-actions">
        <Button variant="primary" onClick={() => navigate('compare')}>Compare with your current plan</Button>
      </div>
    </Card>
  );
}

function WaitingCard() {
  const { view, note } = useClientApp();
  const countered = note === 'countered';
  return (
    <Card title={countered ? 'You asked for a new offer' : 'No offer yet'}>
      <p>
        {countered
          ? 'Your provider is searching again with your choices. The new offer shows up here with its price and delivery date.'
          : `Your provider is working out what adding this change would move in the ${view.lastAgreed.releaseName} launch. The offer shows up here with its price and delivery date.`}
      </p>
      <ol className="sela-steps" aria-label="Where your request is">
        <li className="is-done"><span className="sela-dot sela-dot--stage" aria-hidden="true" />Request sent</li>
        <li className="is-current" aria-current="step"><span className="sela-dot sela-dot--hollow" aria-hidden="true" />Provider is estimating</li>
        <li><span className="sela-dot sela-dot--hollow" aria-hidden="true" />Offer for you to review</li>
      </ol>
    </Card>
  );
}

/** C1Stale: the offer stays readable, but it cannot be accepted or countered (T12). */
function BlockedOfferCard() {
  const { view, block, staleOffer } = useClientApp();
  const offer = view.offer ?? staleOffer!;
  const option = offer.options[0];
  const reasonId = 'sela-blocked-reason';
  const expired = block?.kind === 'expired';
  return (
    <Card title={expired ? 'This offer expired' : 'This offer is out of date'} meta={`Offer ${offer.version}`}>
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
    </Card>
  );
}

function AnsweredCard() {
  const { view, navigate } = useClientApp();
  return (
    <Card title="You accepted this offer">
      <p>
        {view.status === 'Verified'
          ? 'The change is in your plan.'
          : 'Your provider confirms it separately before anything in your plan changes.'}
      </p>
      <div className="sela-actions">
        <Button variant="primary" onClick={() => navigate('result')}>See the result</Button>
      </div>
    </Card>
  );
}

function WithdrawnCard() {
  const { view } = useClientApp();
  return (
    <Card title="You withdrew this request">
      <p>
        Your provider stopped working on it and any open offer closed. Your plan for the {view.lastAgreed.releaseName} launch stays as it
        was. You can send a new request at any time.
      </p>
    </Card>
  );
}

export function RequestScreen() {
  const app = useClientApp();
  const { view, block, staleOffer, sample, navigate, busy } = app;
  const reachable = useReachable();
  const blocked = block && (block.kind === 'stale' || block.kind === 'expired') && !hasAccepted(view);
  let main;
  if (view.status === 'Withdrawn') main = <WithdrawnCard />;
  else if (hasAccepted(view)) main = <AnsweredCard />;
  else if (blocked && (view.offer || staleOffer)) main = <BlockedOfferCard />;
  else if (view.offer) main = <OfferCard />;
  else main = <WaitingCard />;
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
      <div className="sela-split">
        <div className="sela-split__main sela-stack">
          {main}
          <CurrentPlanCard />
        </div>
        <RequestAside />
      </div>
    </ClientPage>
  );
}
