import type { KeyboardEvent, ReactNode } from 'react';
import { useId, useRef } from 'react';
import { useSlidingIndicator } from '../motion.ts';

export interface SegmentOption<V extends string> {
  value: V;
  label: ReactNode;
  /** Small second line, e.g. the cost on that day. */
  sub?: ReactNode;
  /** Accessible name when the visible label is abbreviated. */
  ariaLabel?: string;
}

export interface SegmentedControlProps<V extends string> {
  label: string;
  options: SegmentOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  /** Extra description read after the label. */
  describedBy?: string;
}

/**
 * Single-choice segmented control with radio-group semantics (WAI-ARIA APG):
 * one tab stop, arrow keys move and select, Home/End jump to the ends. The raised
 * selected pill is one element that slides to the new choice instead of jumping.
 */
export function SegmentedControl<V extends string>({ label, options, value, onChange, describedBy }: SegmentedControlProps<V>) {
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = options.findIndex((o) => o.value === value);
  const tabStop = selected >= 0 ? selected : 0;
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const sliding = useSlidingIndicator(track, pill, () => (selected >= 0 ? refs.current[selected] : null), selected);

  const move = (to: number) => {
    const i = (to + options.length) % options.length;
    onChange(options[i].value);
    refs.current[i]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const keys: Record<string, () => void> = {
      ArrowRight: () => move(i + 1),
      ArrowDown: () => move(i + 1),
      ArrowLeft: () => move(i - 1),
      ArrowUp: () => move(i - 1),
      Home: () => move(0),
      End: () => move(options.length - 1),
    };
    const run = keys[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  return (
    <div className="sela-seg">
      <span id={labelId} className="sela-seg__label">{label}</span>
      <div ref={track} role="radiogroup" aria-labelledby={labelId} aria-describedby={describedBy} className="sela-seg__track" data-sliding={sliding || undefined}>
        <span ref={pill} className="sela-seg__pill" aria-hidden="true" />
        {options.map((o, i) => (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={i === selected}
            aria-label={o.ariaLabel}
            tabIndex={i === tabStop ? 0 : -1}
            className="sela-seg__option"
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <span>{o.label}</span>
            {o.sub !== undefined && <span className="sela-seg__sub">{o.sub}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
