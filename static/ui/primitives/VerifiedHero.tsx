// Peak-end moment for a verified result (P4 result, C4): a deep ink band with the
// success check, a sentence-case headline, one line built from the real data and
// the summit illustration, then three key figures. Render it only once the
// execution is verified; it never stands in for a pending state.
//
// Motion on arrival: the check draws in, the text fades up, the figures count up
// (150-350ms, eased out, staggered 60ms) and the flag rises once. No confetti.
// Static under prefers-reduced-motion (CSS animations off, counts jump).
import { useId, type ReactNode } from 'react';
import type { IsoDate, Money } from '../../../src/shared/types.ts';
import { formatMoney, formatMonthDay, listText } from '../format.ts';
import { CountUp } from './CountUp.tsx';

export interface HeroStat {
  key: string;
  label: string;
  /** Final figure; counted up from 0 on arrival. Null shows `hidden` instead. */
  value: number | null;
  format?: (n: number) => string;
  hidden?: ReactNode;
}

export interface VerifiedHeroProps {
  /** "Verified in Jira" or "Verified in sample". */
  source: string;
  headline: string;
  sub: string;
  stats: HeroStat[];
}

/** "December 23 holds. Payment audit stays protected." from the plan's dates and kept features. */
export function verifiedSub(targetDate: IsoDate, deliveryDate: IsoDate, kept: string[]): string {
  const date = deliveryDate <= targetDate ? `${formatMonthDay(targetDate)} holds.` : `Delivery moves to ${formatMonthDay(deliveryDate)}.`;
  const names = [...new Set(kept)];
  if (!names.length) return date;
  return `${date} ${listText(names)} ${names.length === 1 ? 'stays' : 'stay'} protected.`;
}

/** A money figure that counts in whole dollars when the amount is whole. */
export function moneyStat(key: string, label: string, m: Money | null): HeroStat {
  return {
    key,
    label,
    value: m?.minor ?? null,
    format: (n) => (m ? formatMoney({ currency: m.currency, minor: m.minor % 100 === 0 ? Math.round(n / 100) * 100 : n }) : ''),
    hidden: 'Not set',
  };
}

/** Path up to a flag on a summit. Four flat tones from the palette; only used here. */
export function SummitIllustration() {
  return (
    <svg className="sela-hero__art" viewBox="0 0 1200 140" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <path className="sela-hero__range" d="M0 140V92l150-30 140 26 170-46 120 30 140-40 150 34 160-32 170 24v82z" />
      <path className="sela-hero__peak" d="M330 140l210-60 60-40 70 40 230 60z" />
      <path className="sela-hero__hill" d="M0 140v-26l220-22 230 30 90 18zM760 140l200-34 240 14v20z" />
      <path className="sela-hero__trail" d="M470 140c40-12 36-26 74-34s40-22 52-36 4-22 4-30" />
      <g className="sela-hero__flag">
        <path className="sela-hero__pole" d="M600 40V12" />
        <path className="sela-hero__pennant" d="M600 12l26 7-26 8z" />
      </g>
    </svg>
  );
}

function SuccessCheck() {
  return (
    <span className="sela-hero__check" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
        <path pathLength={1} d="M5.5 12.5l4.25 4.25L18.5 8" />
      </svg>
    </span>
  );
}

export function VerifiedHero({ source, headline, sub, stats }: VerifiedHeroProps) {
  const id = useId();
  return (
    <section className="sela-hero" aria-labelledby={id} data-testid="verified-hero">
      <div className="sela-hero__band">
        <div className="sela-hero__text">
          <SuccessCheck />
          <p className="sela-hero__source">{source}</p>
          <h2 id={id} className="sela-hero__headline">{headline}</h2>
          <p className="sela-hero__sub">{sub}</p>
        </div>
        <SummitIllustration />
      </div>
      {stats.length > 0 && (
        <dl className="sela-hero__stats">
          {stats.map((s, i) => (
            <div key={s.key} className="sela-hero__stat" data-stat={s.key}>
              <dt>{s.label}</dt>
              <dd>
                {s.value === null ? s.hidden ?? 'Hidden' : <CountUp value={s.value} format={s.format} from={0} delay={120 + i * 60} duration={350} />}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
