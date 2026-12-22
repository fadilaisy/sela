// Line icons for the stage stepper, drawn by hand on a 24px grid: stroke 1.75,
// round caps, currentColor, no fill. No icon library.
import type { ReactNode } from 'react';

export type StageIconName = 'request' | 'compare' | 'offer' | 'confirm' | 'done';

const PATHS: Record<StageIconName, ReactNode> = {
  // Bar chart: the request and the remaining work.
  request: (
    <>
      <rect x="4.5" y="12" width="3.5" height="7.5" rx="1" />
      <rect x="10.25" y="5" width="3.5" height="14.5" rx="1" />
      <rect x="16" y="9" width="3.5" height="10.5" rx="1" />
    </>
  ),
  // Document with a folded corner: the what-if or the comparison.
  compare: (
    <>
      <path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z" />
      <path d="M14 3.5V8h4.5" />
      <path d="M9 12.5h6M9 16h4" />
    </>
  ),
  // Two speech bubbles: the offer and the answer.
  offer: (
    <>
      <path d="M15.5 7V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H6v2.75L9 13" />
      <path d="M10.5 9h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H18v2.75L14.75 18H10.5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" />
    </>
  ),
  // Shield with a check: confirmed (provider) or waiting for that confirmation (client).
  confirm: (
    <>
      <path d="M12 3.25l7 2.75v5.25c0 4.4-2.9 8-7 9.5-4.1-1.5-7-5.1-7-9.5V6z" />
      <path d="M9 12l2.25 2.25L15.25 10" />
    </>
  ),
  // Flag on a pole: verified, done.
  done: (
    <>
      <path d="M5.5 21V3.75" />
      <path d="M5.5 4.5c2.75-1.5 5.25 1.5 8 0s3.75-1 5.5 0v8.5c-1.75-1-2.75-1.5-5.5 0s-5.25-1.5-8 0" />
    </>
  ),
};

export function StageIcon({ name, size = 18 }: { name: StageIconName; size?: number }) {
  return (
    <svg
      className="sela-stage-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
