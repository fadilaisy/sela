// C2 compare alternatives: each option's later-release moves, customer price,
// delivery date and quote expiry, next to the current plan, with a protected
// wishlist (client locks). Protecting a feature an option moves turns "accept"
// into "ask for a new offer".
import { useId } from 'react';
import type { ClientOption } from '../../../../src/shared/api.ts';
import { formatMoney, formatShortDate, listText } from '../../../ui/format.ts';
import { Button, Card, LockIcon, Notice, RadioCards, Toggle } from '../../../ui/primitives/index.ts';
import { expiryDate } from '../actions.ts';
import { useClientApp } from '../App.tsx';
import { ClientPage } from '../shell.tsx';
import { headline, laterReleaseName } from '../text.ts';
import { ErrorNotice, StatusPill, useReachable } from './common.tsx';
import { OptionPlan, optionTags } from './OptionPlan.tsx';

/** Protected features the option would move: the reason it cannot be accepted as is. */
export function conflicts(option: ClientOption, protectedIds: Set<string>): string[] {
  return option.deferred.filter((d) => protectedIds.has(d.deliverableId)).map((d) => d.name);
}

export function CompareScreen() {
  const { view, block, sample, navigate, busy, selectedOptionId, selectOption, protectedIds, toggleProtected, protectSaved } = useClientApp();
  const reachable = useReachable();
  const headingId = useId();
  const reasonId = useId();
  const offer = view.offer;
  const option = offer?.options.find((o) => o.optionId === selectedOptionId) ?? offer?.options[0] ?? null;
  const requestLocks = new Set(view.clientLocks.map((l) => l.deliverableId));
  const clash = option ? conflicts(option, protectedIds) : [];
  const moved = new Set(option?.deferred.map((d) => d.deliverableId) ?? []);
  const release = view.lastAgreed.releaseName;
  const releaseDate = formatShortDate(view.lastAgreed.targetDate);

  return (
    <ClientPage
      screen="compare"
      stage="whatif"
      title="What changes with this offer"
      status={<StatusPill view={view} block={block} />}
      sub="Protect anything you can't lose. Your provider then makes a new offer that keeps it."
      sample={sample}
      reachable={reachable}
      onNavigate={navigate}
      busy={busy}
    >
      <ErrorNotice />
      <div className="sela-actions">
        <Button variant="quiet" onClick={() => navigate('request')}>Back to request</Button>
      </div>
      {block && (
        <Notice tone="warning" title="You can't answer this offer">
          <span id={reasonId}>{block.message}</span>
        </Notice>
      )}
      {offer && option && (
        <>
          <section className="sela-tradeoff" aria-label="Offer at a glance">
            <span><small>Delivered</small><strong>{formatShortDate(option.deliveryDate)}</strong></span>
            <span><small>Move to {laterReleaseName(option)}</small><strong>{option.deferred.length} {option.deferred.length === 1 ? 'feature' : 'features'}</strong></span>
            <span><small>Added to fixed price</small><strong>{formatMoney(option.customerPrice)}</strong></span>
          </section>
          {/* Mobbin: Klaviyo compare plans (cards side by side, ink Select at the bottom, stacked on phone) */}
          <Card title={<span id={headingId}>{offer.options.length > 1 ? `Choose one of ${offer.options.length} options` : 'The offer'}</span>} meta={`Offer ${offer.version} for ${headline(view)}`}>
            {offer.options.length > 1 ? <RadioCards
              labelledBy={headingId}
              className="sela-compare"
              value={option.optionId}
              onChange={selectOption}
              selectLabel="Select"
              options={offer.options.map((o) => ({
                value: o.optionId,
                content: <OptionPlan view={view} offer={offer} option={o} protectedIds={protectedIds} tags={optionTags(view, offer, o, protectedIds)} />,
              }))}
            /> : <p>{offer.validUntil ? `Respond by ${formatShortDate(expiryDate(offer.validUntil))}.` : 'No response deadline set.'}</p>}
          </Card>

          {/* Mobbin: Lyssna compare table (highlighted row for what the user cares about: protected features) */}
          <Card flush title="Feature by feature" meta={`Now: ${release} · ${releaseDate}`}>
            <div className="sela-compare-table" role="table" aria-label={`Your current plan compared with ${option.label}`}>
              <div role="row" className="sela-compare-row sela-compare-row--head">
                <span role="columnheader">Feature</span>
                <span role="columnheader">Now</span>
                <span role="columnheader">With this offer</span>
                <span role="columnheader"><span className="sela-visually-hidden">Protect</span></span>
              </div>
              {option.added.map((a) => (
                <div role="row" key={a.deliverableId} className="sela-compare-row is-added">
                  <span role="cell" className="sela-compare-row__name">{a.name}</span>
                  <span role="cell"><span className="sela-tag">Not planned</span></span>
                  <span role="cell"><span className="sela-tag sela-tag--launch">{release}</span></span>
                  <span role="cell" />
                </div>
              ))}
              {view.lastAgreed.milestones.map((m) => {
                // In the shared sample Protect itself saves request locks, so they stay switchable.
                const fixed = requestLocks.has(m.deliverableId) && !protectSaved;
                const on = protectedIds.has(m.deliverableId);
                const goes = moved.has(m.deliverableId);
                return (
                  <div role="row" key={m.deliverableId} className={on ? 'sela-compare-row is-protected' : 'sela-compare-row'}>
                    <span role="cell" className="sela-compare-row__name">{m.name}</span>
                    <span role="cell"><span className="sela-tag sela-tag--launch">{release}</span></span>
                    <span role="cell">
                      <span className={goes ? 'sela-tag sela-tag--later' : 'sela-tag sela-tag--launch'}>
                        {goes ? `${laterReleaseName(option)} release` : release}
                      </span>
                    </span>
                    <span role="cell" className="sela-compare-row__lock">
                      <Toggle
                        pressed={on}
                        onPressedChange={() => toggleProtected(m.deliverableId)}
                        label={`Protect ${m.name}`}
                        disabled={fixed}
                        title={fixed ? 'Protected in your request' : undefined}
                      >
                        <LockIcon locked={on} />
                        <span>{on ? 'Protected' : 'Protect'}</span>
                      </Toggle>
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>

          {clash.length > 0 && (
            <Notice title={`This option moves ${listText(clash)}`}>
              Protecting it means asking for a new offer instead of accepting this one.
            </Notice>
          )}
          <div className="sela-actions">
            <Button
              variant={clash.length ? 'primary' : 'secondary'}
              disabled={!!block}
              aria-describedby={block ? reasonId : undefined}
              onClick={() => navigate('counter')}
            >
              Ask for a new offer
            </Button>
            <Button
              variant={clash.length ? 'secondary' : 'primary'}
              disabled={!!block || clash.length > 0}
              aria-describedby={block ? reasonId : undefined}
              onClick={() => navigate('accept')}
            >
              Accept this option
            </Button>
            <span className="sela-meta">You review exactly what you accept before anything is final.</span>
          </div>
        </>
      )}
      {!offer && !block && <Notice title="There is no open offer to compare yet." />}
    </ClientPage>
  );
}
