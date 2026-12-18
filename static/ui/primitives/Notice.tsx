import type { ReactNode } from 'react';

export type NoticeTone = 'neutral' | 'warning' | 'success' | 'danger';

export interface NoticeProps {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  /** Trailing controls (e.g. a retry button). */
  action?: ReactNode;
  /** Announce politely when it appears (status), or not at all (default). */
  live?: boolean;
  className?: string;
}

function InfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" strokeLinecap="round" />
    </svg>
  );
}

/** Neutral info box with an icon (PILOT: info notes are neutral, not tinted). */
export function Notice({ tone = 'neutral', title, children, action, live, className }: NoticeProps) {
  return (
    <div
      role={live ? 'status' : undefined}
      className={['sela-notice', tone !== 'neutral' && `sela-notice--${tone}`, className].filter(Boolean).join(' ')}
    >
      <span className="sela-notice__icon"><InfoIcon /></span>
      <div className="sela-notice__body">
        {title && <span className="sela-notice__title">{title}</span>}
        {children && <span>{children}</span>}
      </div>
      {action}
    </div>
  );
}
