import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ToggleProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  /** Accessible name, e.g. "Lock Saved filters". Stays the same in both states. */
  label: string;
  children?: ReactNode;
}

/** Real toggle button (aria-pressed). Selected = tint + 2px darker stage border. */
export function Toggle({ pressed, onPressedChange, label, children, className, ...rest }: ToggleProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      className={['sela-toggle', className].filter(Boolean).join(' ')}
      onClick={() => onPressedChange(!pressed)}
      {...rest}
    >
      {children}
    </button>
  );
}

export function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d={locked ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.5-2'} />
    </svg>
  );
}
