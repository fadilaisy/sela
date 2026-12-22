import type { Money as MoneyValue } from '../../../src/shared/types.ts';
import { formatMoney } from '../format.ts';
import { useCountUp } from '../motion.ts';
import { countStep } from './CountUp.tsx';

export interface MoneyProps {
  value: MoneyValue | null;
  /** Shown instead of an amount when the value is unknown. Never "$0" (T6). */
  hiddenLabel?: string;
  /** Why it is hidden, read by screen readers and shown as a tooltip. */
  hiddenReason?: string;
  className?: string;
  /** Inside a sentence: Inter with tabular figures instead of IBM Plex Mono. */
  inline?: boolean;
  /** Count to a new amount when it changes ($0 to $200 over 300ms) instead of swapping it. */
  animate?: boolean;
}

function AnimatedAmount({ value }: { value: MoneyValue }) {
  const shown = useCountUp(value.minor);
  // Whole-dollar targets count in whole dollars, so no cents flash by.
  return <>{formatMoney({ currency: value.currency, minor: countStep(shown, value.minor, 100) })}</>;
}

export function Money({ value, hiddenLabel = 'Hidden', hiddenReason = 'Amount unknown', className, inline, animate }: MoneyProps) {
  if (value === null) {
    return (
      <span className={['sela-money--hidden', className].filter(Boolean).join(' ')} title={hiddenReason}>
        {hiddenLabel}
        <span className="sela-visually-hidden">: {hiddenReason}</span>
      </span>
    );
  }
  return (
    <span className={[inline ? 'sela-money--inline' : 'sela-money', className].filter(Boolean).join(' ')}>
      {animate ? <AnimatedAmount value={value} /> : formatMoney(value)}
    </span>
  );
}
