import type { KeyboardEvent, ReactNode } from 'react';
import { useRef } from 'react';
import { useFlip, useSlidingIndicator } from '../motion.ts';

export interface RadioCardOption<V extends string> {
  value: V;
  /** Card content. The accessible name comes from `ariaLabel` when given, else from the content. */
  content: ReactNode;
  ariaLabel?: string;
  /** Id of extra text read after the name (e.g. why the card is unavailable). */
  describedBy?: string;
}

export interface RadioCardsProps<V extends string> {
  /** Id of the visible heading that names the group. */
  labelledBy: string;
  options: RadioCardOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  className?: string;
  /**
   * Shows a full-width bar at the bottom of each card reading this label, or
   * "Selected" on the checked card (Klaviyo "Select Plan"). Part of the radio, not a
   * separate button, so the group keeps one tab stop. Without it a small mark is shown.
   */
  selectLabel?: string;
  /** When this changes (a new offer), cards slide from where they were (FLIP); new ones fade in. */
  flipTrigger?: unknown;
}

/**
 * Selectable cards with radio-group semantics (WAI-ARIA APG): one tab stop, arrow
 * keys move and select, Home/End jump to the ends, Space selects. Selected = tint
 * plus a 2px darker stage border and a "Selected" mark (PILOT), drawn by one raised
 * element that slides between cards instead of jumping.
 */
export function RadioCards<V extends string>({ labelledBy, options, value, onChange, className, selectLabel, flipTrigger }: RadioCardsProps<V>) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const selected = options.findIndex((o) => o.value === value);
  const group = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  // The selected tint and border are one raised element that slides to the new card.
  const sliding = useSlidingIndicator(group, mark, () => (selected >= 0 ? refs.current[selected] ?? null : null), value);
  useFlip(group, flipTrigger ?? null);
  const tabStop = selected >= 0 ? selected : 0;

  const move = (to: number) => {
    const i = (to + options.length) % options.length;
    onChange(options[i].value);
    refs.current[i]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, i: number) => {
    const keys: Record<string, () => void> = {
      ArrowRight: () => move(i + 1),
      ArrowDown: () => move(i + 1),
      ArrowLeft: () => move(i - 1),
      ArrowUp: () => move(i - 1),
      Home: () => move(0),
      End: () => move(options.length - 1),
      ' ': () => onChange(options[i].value),
      Enter: () => onChange(options[i].value),
    };
    const run = keys[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  return (
    <div
      ref={group}
      role="radiogroup"
      aria-labelledby={labelledBy}
      className={['sela-radio-cards', className].filter(Boolean).join(' ')}
      data-sliding={sliding || undefined}
    >
      <span ref={mark} className="sela-radio-cards__mark" aria-hidden="true" />
      {options.map((o, i) => (
        <div
          key={o.value}
          data-flip-key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="radio"
          aria-checked={i === selected}
          aria-label={o.ariaLabel}
          aria-describedby={o.describedBy}
          tabIndex={i === tabStop ? 0 : -1}
          className="sela-choice"
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {o.content}
          {selectLabel ? (
            <span className="sela-choice__select" aria-hidden="true">{i === selected ? 'Selected' : selectLabel}</span>
          ) : (
            i === selected && <span className="sela-selected-mark" aria-hidden="true">Selected</span>
          )}
        </div>
      ))}
    </div>
  );
}
