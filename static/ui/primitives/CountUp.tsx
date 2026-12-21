import { useCountUp } from '../motion.ts';

export interface CountUpProps {
  value: number;
  /** Turns the in-between number into text; gets whole steps when `value` is whole. */
  format?: (n: number) => string;
  className?: string;
  /** Milliseconds; 300 by default. */
  duration?: number;
  /** Count up from this figure on first paint (an arrival). */
  from?: number;
  /** Milliseconds before the first count starts (a stagger, 80ms or less). */
  delay?: number;
}

/** The figure to show for `shown` on the way to `value`: whole steps when the target is whole. */
export function countStep(shown: number, value: number, step = 1): number {
  if (shown === value) return value;
  return value % step === 0 ? Math.round(shown / step) * step : Math.round(shown);
}

/**
 * A number that counts to its new value when it changes (300ms, eased out) and
 * always ends on the exact value. Tabular figures keep the digits from jittering.
 * Instant under prefers-reduced-motion.
 */
export function CountUp({ value, format = String, className, duration, from, delay }: CountUpProps) {
  const shown = useCountUp(value, duration, { from, delay });
  return <span className={['sela-tnum', className].filter(Boolean).join(' ')}>{format(countStep(shown, value))}</span>;
}
