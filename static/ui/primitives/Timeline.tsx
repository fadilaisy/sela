import type { ReactNode } from 'react';

export type TimelineState = 'done' | 'current' | 'todo' | 'blocked';

export interface TimelineItem {
  key: string;
  title: ReactNode;
  detail?: ReactNode;
  /** Timestamp or date shown under the title (Airbnb "June 3rd at 10:35"). */
  time?: ReactNode;
  state: TimelineState;
  /** Small chip after the title, e.g. "In progress" on the current step (Hers). */
  chip?: ReactNode;
}

export interface TimelineProps {
  label: string;
  items: TimelineItem[];
  /** 'check': done = check, current = dot, todo = hollow (Airbnb, Hers, Contra).
   *  'number': done = check, others show their number (Upwork milestones). */
  marker?: 'check' | 'number';
  className?: string;
}

const STATE_TEXT: Record<TimelineState, string> = {
  done: ' (done)',
  current: ' (in progress)',
  todo: ' (not yet)',
  blocked: ' (blocked)',
};

function CheckMark() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

function CrossMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

// Mobbin: Airbnb data request summary, Hers status timeline, Upwork contract milestones
/**
 * Vertical timeline: a marker per step joined by a line. Done steps carry a check,
 * the current one a filled dot (or its number) in the stage colour, future steps are
 * hollow and muted. The state is also spelled out for screen readers.
 */
export function Timeline({ label, items, marker = 'check', className }: TimelineProps) {
  return (
    <ol aria-label={label} className={['sela-timeline', `sela-timeline--${marker}`, className].filter(Boolean).join(' ')}>
      {items.map((it, i) => (
        <li key={it.key} className={`sela-timeline__item is-${it.state}`} aria-current={it.state === 'current' ? 'step' : undefined}>
          <span className="sela-timeline__marker" aria-hidden="true">
            {it.state === 'done' ? <CheckMark /> : it.state === 'blocked' ? <CrossMark /> : marker === 'number' ? i + 1 : null}
          </span>
          <span className="sela-timeline__body">
            <span className="sela-timeline__head">
              <span className="sela-timeline__title">
                {it.title}
                <span className="sela-visually-hidden">{STATE_TEXT[it.state]}</span>
              </span>
              {it.chip && <span className="sela-timeline__chip">{it.chip}</span>}
            </span>
            {it.time && <span className="sela-timeline__time">{it.time}</span>}
            {it.detail && <span className="sela-timeline__detail">{it.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
