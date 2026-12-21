// Formatting shared by the Custom UIs. Dates are calendar dates (IsoDate) unless a
// function says it takes a date-time, so weekday labels never shift by time zone.
import type { IsoDate, IsoDateTime, Money } from '../../src/shared/types.ts';

const utc = (d: IsoDate) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
};

/** "Fri, Dec 18" */
export function formatWeekdayDate(d: IsoDate): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(utc(d));
}

/** "Friday, December 18" for screen readers. */
export function formatLongDate(d: IsoDate): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(utc(d));
}

/** "Dec 18" */
export function formatShortDate(d: IsoDate): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(utc(d));
}

/** "December 23" */
export function formatMonthDay(d: IsoDate): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(utc(d));
}

/** "Dec 19, 9:00" in the baseline's time zone. */
export function formatDateTime(t: IsoDateTime, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone,
  }).formatToParts(new Date(t));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('month')} ${get('day')}, ${Number(get('hour'))}:${get('minute')}`;
}

/** Calendar date of a moment in a time zone. */
export function dateInZone(t: IsoDateTime, timeZone: string): IsoDate {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(new Date(t));
}

export function addDays(d: IsoDate, n: number): IsoDate {
  const x = utc(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** UTC offset of a zone on a date, as "-05:00". */
function offsetIn(d: IsoDate, timeZone: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${d}T12:00:00Z`))
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-]\d\d:\d\d)/.exec(name);
  return m ? m[1] : '+00:00';
}

/** Last second of a calendar day in a zone: the quote expiry for "valid until Dec 20". */
export function endOfDayIn(d: IsoDate, timeZone: string): IsoDateTime {
  return `${d}T23:59:59${offsetIn(d, timeZone)}`;
}

export function formatMoney(m: Money): string {
  const whole = m.minor % 100 === 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: m.currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(m.minor / 100);
}

/** "Usage insights, Bulk import and Email digests" */
export function listText(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** "16 backend + 8 frontend h"; unknown hours print as "? h". */
export function hoursText(h: Record<string, number | null | undefined>, skills: string[]): string {
  return `${skills.map((s) => `${h[s] ?? '?'} ${s}`).join(' + ')} h`;
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
