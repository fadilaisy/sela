import { useLayoutEffect, useRef } from 'react';
import { useSlidingIndicator } from '../motion.ts';

export interface Step {
  key: string;
  label: string;
  state: 'done' | 'current' | 'todo';
  /** Makes the step a button that navigates there. */
  onSelect?: () => void;
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

/** Current step of the last stepper shown, per label, so the next screen's stepper slides from there. */
const lastCurrent = new Map<string, number>();

/**
 * Compact numbered stage stepper; only the current number carries the stage colour.
 * The filled current marker is one element that slides from the previous screen's
 * step to this one. At phone width (<=480px) it collapses to one row: numbered dots
 * for every step and "Step 2 of 4 · What-if" on the current one. Other labels stay
 * for screen readers.
 */
export function Stepper({ steps, label = 'Stage' }: { steps: Step[]; label?: string }) {
  const nav = useRef<HTMLElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const current = steps.findIndex((s) => s.state === 'current');
  const previous = useRef(lastCurrent.get(label)).current;
  const num = (i: number | undefined) =>
    i === undefined || i < 0 ? null : nav.current?.querySelectorAll<HTMLElement>('.sela-stepper__num')[i] ?? null;
  const sliding = useSlidingIndicator(nav, marker, () => num(current), current, () => num(previous));
  useLayoutEffect(() => {
    // A stepper with no current step (a loading skeleton) leaves the last place alone.
    if (current >= 0) lastCurrent.set(label, current);
  }, [label, current]);

  return (
    <nav ref={nav} aria-label={label} className="sela-stepper" data-sliding={sliding || undefined}>
      <span ref={marker} className="sela-stepper__marker" aria-hidden="true" />
      <ol>
        {steps.map((s, i) => {
          const cls = `sela-stepper__item sela-stepper__item--${s.state}`;
          const body = (
            <>
              <span className="sela-stepper__num" aria-hidden="true">{s.state === 'done' ? <Check /> : i + 1}</span>
              {s.state === 'current' && (
                <span className="sela-stepper__count" aria-hidden="true">Step {i + 1} of {steps.length} · </span>
              )}
              <span className="sela-stepper__label">{s.label}</span>
              {s.state === 'done' && <span className="sela-visually-hidden"> (done)</span>}
            </>
          );
          return (
            <li key={s.key}>
              {s.state === 'current' ? (
                <span className={cls} aria-current="step">{body}</span>
              ) : s.onSelect ? (
                <button type="button" className={cls} onClick={s.onSelect}>{body}</button>
              ) : (
                <span className={cls}>{body}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
