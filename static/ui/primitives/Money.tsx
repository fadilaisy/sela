import type { Money as MoneyValue } from '../../../src/shared/types.ts';
import { formatMoney } from '../format.ts';

export interface MoneyProps {
  value: MoneyValue | null;
  /** Shown instead of an amount when the value is unknown. Never "$0" (T6). */
  hiddenLabel?: string;
  /** Why it is hidden, read by screen readers and shown as a tooltip. */
  hiddenReason?: string;
  className?: string;
  /** Inside a sentence: Inter with tabular figures instead of IBM Plex Mono. */
  inline?: boolean;
}

export function Money({ value, hiddenLabel = 'Hidden', hiddenReason = 'Amount unknown', className, inline }: MoneyProps) {
  if (value === null) {
    return (
      <span className={['sela-money--hidden', className].filter(Boolean).join(' ')} title={hiddenReason}>
        {hiddenLabel}
        <span className="sela-visually-hidden">: {hiddenReason}</span>
      </span>
    );
  }
  return <span className={[inline ? 'sela-money--inline' : 'sela-money', className].filter(Boolean).join(' ')}>{formatMoney(value)}</span>;
}
