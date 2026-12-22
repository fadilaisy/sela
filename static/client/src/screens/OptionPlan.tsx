// One offer option as the client sees it: tags, large price, dates and what moves
// or stays. Pure (props only, no app context) so the provider's publish screen can
// render the exact same card from toClientView() as its preview. Client-safe data only.
import type { ClientOffer, ClientOption, ClientRequestView } from '../../../../src/shared/api.ts';
import { formatShortDate, listText } from '../../../ui/format.ts';
import { LockIcon, Money } from '../../../ui/primitives/index.ts';
import { expiryDate } from '../actions.ts';
import { laterReleaseName } from '../text.ts';

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

function Cross() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export interface OptionPlanProps {
  view: ClientRequestView;
  offer: ClientOffer;
  option: ClientOption;
  /** Deliverables the client protected; marked in the list. */
  protectedIds: Set<string>;
  /** Small tags next to the name, e.g. "Keeps Payment audit", "Cheapest". */
  tags?: string[];
}

/** Klaviyo-style tags: "Keeps <protected>" when the option keeps everything protected, "Cheapest" among several. */
export function optionTags(view: ClientRequestView, offer: ClientOffer, option: ClientOption, protectedIds: Set<string>): string[] {
  const tags: string[] = [];
  const moved = new Set(option.deferred.map((d) => d.deliverableId));
  const kept = view.lastAgreed.milestones.filter((m) => protectedIds.has(m.deliverableId));
  if (kept.length && kept.every((k) => !moved.has(k.deliverableId))) tags.push(`Keeps ${listText(kept.map((k) => k.name))}`);
  if (offer.options.length > 1) {
    const min = Math.min(...offer.options.map((o) => o.customerPrice.minor));
    const cheapest = offer.options.filter((o) => o.customerPrice.minor === min);
    if (cheapest.length === 1 && cheapest[0].optionId === option.optionId) tags.push('Cheapest');
  }
  return tags;
}

// Mobbin: Klaviyo compare plans (plan card: tag, large price, check/cross list)
export function OptionPlan({ view, offer, option, protectedIds, tags = [] }: OptionPlanProps) {
  const moved = new Set(option.deferred.map((d) => d.deliverableId));
  const later = laterReleaseName(option);
  const release = view.lastAgreed.releaseName;
  const items = [
    ...option.added.map((a) => ({ id: a.deliverableId, name: a.name, kind: 'added' as const })),
    ...view.lastAgreed.milestones.map((m) => ({ id: m.deliverableId, name: m.name, kind: moved.has(m.deliverableId) ? ('moves' as const) : ('stays' as const) })),
  ];
  return (
    <>
      <span className="sela-plan-card__head">
        <span className="sela-choice__name">{option.label}</span>
        {tags.map((t) => <span key={t} className="sela-plan-card__tag">{t}</span>)}
      </span>
      <span className="sela-plan-card__price">
        <Money value={option.customerPrice} className="sela-plan-card__amount" animate />
        <span className="sela-meta">added to your fixed price</span>
      </span>
      <span className="sela-choice__line">
        Delivered {formatShortDate(option.deliveryDate)} · Answer by {offer.validUntil ? formatShortDate(expiryDate(offer.validUntil)) : 'no deadline set'}
      </span>
      <span className="sela-plan-card__label">{release} includes:</span>
      <span className="sela-plan-card__list">
        {items.map((it) => (
          <span key={it.id} className={`sela-plan-card__item is-${it.kind}`}>
            <span className="sela-plan-card__icon">{it.kind === 'moves' ? <Cross /> : <Check />}</span>
            <span className="sela-plan-card__text">
              {it.kind === 'moves' ? <>{it.name}, moved to {later}</> : it.kind === 'added' ? <>{it.name}, added</> : it.name}
              {protectedIds.has(it.id) && (
                <span className="sela-plan-card__kept">
                  <LockIcon locked /> {it.kind === 'moves' ? 'you protected this' : 'kept, as you asked'}
                </span>
              )}
            </span>
          </span>
        ))}
      </span>
    </>
  );
}
