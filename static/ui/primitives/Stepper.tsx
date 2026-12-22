import { useLayoutEffect, useRef } from 'react';
import { motionAllowed, useSlidingIndicator } from '../motion.ts';
import { StageIcon, type StageIconName } from './StageIcons.tsx';

export interface Step {
  key: string;
  label: string;
  state: 'done' | 'current' | 'todo';
  /** Line icon in the step's circle; the step number when omitted. */
  icon?: StageIconName;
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

/** Current step of the last stepper shown, per label, so the next screen's stepper fills from there. */
const lastCurrent = new Map<string, number>();

/** Share of the track that is filled: done steps and the current one. */
export function filledFraction(current: number, count: number): number {
  return count > 0 && current >= 0 ? Math.min(1, (current + 1) / count) : 0;
}

const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;

/** Mask that cuts a 2px notch between equal segments, so the steps stay countable. */
function notchMask(count: number): string | undefined {
  if (count < 2) return undefined;
  const stops: string[] = [];
  for (let i = 1; i < count; i++) {
    const at = pct(i / count);
    stops.push(`#000 calc(${at} - 1px)`, `transparent calc(${at} - 1px)`, `transparent calc(${at} + 1px)`, `#000 calc(${at} + 1px)`);
  }
  return `linear-gradient(to right, #000 0, ${stops.join(', ')}, #000 100%)`;
}

/**
 * Stage stepper with connected progress.
 *
 * Desktop: circles with the stage icon (or number) and labels joined by a line; the
 * line is filled in the stage colour up to the current step and muted after it. Done
 * steps keep their icon, tinted in the stage colour; the current one is filled. The filled current marker
 * slides from the previous screen's step to this one.
 *
 * Phone (<=480px): one rounded track of equal segments with a 2px notch between
 * them; done steps and the current one are filled. "Step 3 of 5 · Offer" sits
 * above it, with the current icon before it. Each segment stays the step's own link or button (44px tall hit area),
 * with its label kept for screen readers.
 *
 * The fill grows from where the previous screen left it: eases out, starts at
 * once, and a new step mid-move continues from where it is. Instant with reduced motion.
 */
export function Stepper({ steps, label = 'Stage' }: { steps: Step[]; label?: string }) {
  const nav = useRef<HTMLElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const current = steps.findIndex((s) => s.state === 'current');
  const previous = useRef(lastCurrent.get(label)).current;
  const num = (i: number | undefined) =>
    i === undefined || i < 0 ? null : nav.current?.querySelectorAll<HTMLElement>('.sela-stepper__num')[i] ?? null;
  const sliding = useSlidingIndicator(nav, marker, () => num(current), current, () => num(previous));
  const fraction = filledFraction(current, steps.length);

  // First paint: start the fill and the lines where the previous screen's stepper
  // was, then let the CSS transitions grow them to this step.
  useLayoutEffect(() => {
    if (!motionAllowed() || previous === undefined || previous === current || current < 0) return;
    const root = nav.current;
    if (!root) return;
    const bar = fill.current;
    const lines = Array.from(root.querySelectorAll<HTMLElement>('.sela-stepper__line-fill'));
    const moved = lines.filter((_, i) => i < previous !== i < current);
    if (bar) {
      bar.style.transition = 'none';
      bar.style.width = pct(filledFraction(previous, steps.length));
    }
    for (const el of moved) {
      el.style.transition = 'none';
      el.style.transform = lines.indexOf(el) < previous ? 'scaleX(1)' : 'scaleX(0)';
    }
    void root.offsetWidth; // commit the start before the transitions come back
    if (bar) {
      bar.style.transition = '';
      bar.style.width = pct(fraction);
    }
    for (const el of moved) {
      el.style.transition = '';
      el.style.transform = '';
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    // A stepper with no current step (a loading skeleton) leaves the last place alone.
    if (current >= 0) lastCurrent.set(label, current);
  }, [label, current]);

  return (
    <nav ref={nav} aria-label={label} className="sela-stepper" data-sliding={sliding || undefined}>
      <span ref={marker} className="sela-stepper__marker" aria-hidden="true" />
      <p className="sela-stepper__summary" aria-hidden="true">
        {current >= 0 ? (
          <>
            {steps[current].icon && <StageIcon name={steps[current].icon} />}
            <span className="sela-stepper__count">Step {current + 1} of {steps.length}</span>
            {' · '}
            <span className="sela-stepper__now">{steps[current].label}</span>
          </>
        ) : (
          '\u00a0'
        )}
      </p>
      <div className="sela-stepper__bar">
        <span className="sela-stepper__track" aria-hidden="true" style={{ maskImage: notchMask(steps.length), WebkitMaskImage: notchMask(steps.length) }}>
          <span ref={fill} className="sela-stepper__fill" data-fraction={fraction} style={{ width: pct(fraction) }} />
        </span>
        <ol>
          {steps.map((s, i) => {
            const cls = `sela-stepper__item sela-stepper__item--${s.state}`;
            const body = (
              <>
                <span className="sela-stepper__num" aria-hidden="true">{s.icon ? <StageIcon name={s.icon} /> : s.state === 'done' ? <Check /> : i + 1}</span>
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
                {i < steps.length - 1 && (
                  <span className="sela-stepper__line" aria-hidden="true" data-filled={i < current || undefined}>
                    <span className="sela-stepper__line-fill" />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
