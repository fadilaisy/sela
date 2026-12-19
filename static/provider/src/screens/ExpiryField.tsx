// Quote expiry ("Offer valid until"). Its own field and label, stored apart from
// the forecast day (SRS A04: explicit expiry, distinct from the forecast).
import { useId } from 'react';
import type { IsoDate } from '../../../../src/shared/types.ts';
import { formatShortDate } from '../../../ui/format.ts';

export function expiryError(value: IsoDate | null, min: IsoDate, max: IsoDate): string | null {
  if (!value) return 'Pick the last day the client can accept.';
  if (value < min) return `Pick ${formatShortDate(min)} or later.`;
  if (value > max) return `Pick a day up to the release, ${formatShortDate(max)}.`;
  return null;
}

export function ExpiryField({ value, onChange, min, max }: {
  value: IsoDate | null;
  onChange: (d: IsoDate | null) => void;
  min: IsoDate;
  max: IsoDate;
}) {
  const id = useId();
  const error = expiryError(value, min, max);
  // Checked on every change, so a problem shows while you type. A valid value keeps
  // the neutral border; colour appears only on an error (60:30:10 accent budget).
  return (
    <div className="sela-field">
      <label htmlFor={id} className="sela-field__label">Offer valid until</label>
      <input
        id={id}
        type="date"
        className="sela-input"
        value={value ?? ''}
        min={min}
        max={max}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(e.target.value || null)}
      />
      <span id={`${id}-hint`} className={error ? 'sela-field__error' : 'sela-field__hint'}>
        {error ?? 'Quote expiry, end of that day. Separate from the forecast day.'}
      </span>
    </div>
  );
}
