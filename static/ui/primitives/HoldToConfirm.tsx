import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { motionAllowed } from '../motion.ts';

export interface HoldToConfirmProps {
  /** Button label, e.g. "Confirm and apply". Also its accessible name. */
  children: ReactNode;
  /** Runs once the hold completes or the two-step confirm is accepted. */
  onConfirm: () => unknown;
  disabled?: boolean;
  /** How long to hold, in ms. */
  holdMs?: number;
  /** Question for the two-step confirm, e.g. "Apply 6 changes to Jira now?" */
  prompt: ReactNode;
  /** Label of the second-step button. */
  confirmLabel?: string;
  /** Hint while disabled, e.g. what is still missing. */
  disabledHint?: string;
  /** Hint once the hold completed, while the action runs. */
  doneHint?: string;
  /** 'danger' for a destructive action (withdraw, cancel): surface button with danger text. */
  variant?: 'primary' | 'danger';
}

type Phase = 'idle' | 'holding' | 'releasing' | 'done' | 'asking';

const isHoldKey = (k: string) => k === ' ' || k === 'Enter';
/** A released hold drains four times faster than it fills. */
const DRAIN = 4;

/**
 * The irreversible action: press and hold (pointer, Space or Enter) until the bar
 * fills; letting go early drains it from where it is and nothing happens. Screen
 * reader activation (a click with no pointer or key hold) and the "Confirm in two
 * steps" button open an explicit second step instead of a hold.
 */
export function HoldToConfirm({ children, onConfirm, disabled, holdMs = 1200, prompt, confirmLabel = 'Yes, apply', disabledHint = 'Not available yet', doneHint = 'Applying', variant = 'primary' }: HoldToConfirmProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [hint, setHint] = useState<'start' | 'holding' | 'early' | 'done'>('start');
  const hintId = useId();
  const promptId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const anim = useRef<Animation | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Progress 0..1 as a line through (t0, p0) with slope dir/holdMs.
  const line = useRef({ t0: 0, p0: 0, dir: 0 });
  const viaKey = useRef(false);
  const mounted = useRef(true);
  const phaseRef = useRef<Phase>('idle');

  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };
  const progress = () => {
    const { t0, p0, dir } = line.current;
    return Math.min(1, Math.max(0, p0 + ((Date.now() - t0) / holdMs) * dir));
  };
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const visual = (p: number, rate: number) => {
    const el = fill.current;
    if (!el || !motionAllowed() || typeof el.animate !== 'function') return;
    if (!anim.current) {
      anim.current = el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: holdMs, easing: 'linear', fill: 'both' });
      anim.current.pause();
    }
    const a = anim.current;
    a.currentTime = p * holdMs;
    if (rate === 0) {
      a.pause();
      return;
    }
    a.playbackRate = rate;
    a.play();
  };

  useEffect(() => () => {
    mounted.current = false;
    clear();
  }, []);

  const complete = () => {
    clear();
    line.current = { t0: Date.now(), p0: 1, dir: 0 };
    visual(1, 0);
    go('done');
    setHint('done');
    Promise.resolve()
      .then(onConfirm)
      .finally(() => {
        if (!mounted.current) return;
        line.current = { t0: Date.now(), p0: 0, dir: 0 };
        visual(0, 0);
        go('idle');
        setHint('start');
      });
  };

  const press = () => {
    const ph = phaseRef.current;
    if (disabled || ph === 'holding' || ph === 'done' || ph === 'asking') return;
    clear();
    const p = progress();
    line.current = { t0: Date.now(), p0: p, dir: 1 };
    visual(p, 1);
    go('holding');
    setHint('holding');
    timer.current = setTimeout(complete, (1 - p) * holdMs);
  };

  const release = () => {
    if (phaseRef.current !== 'holding') return;
    clear();
    const p = progress();
    line.current = { t0: Date.now(), p0: p, dir: -DRAIN };
    visual(p, -DRAIN);
    go('releasing');
    setHint('early');
    timer.current = setTimeout(() => {
      line.current = { t0: Date.now(), p0: 0, dir: 0 };
      visual(0, 0);
      go('idle');
    }, (p * holdMs) / DRAIN);
  };

  const ask = () => {
    if (disabled) return;
    clear();
    line.current = { t0: Date.now(), p0: 0, dir: 0 };
    visual(0, 0);
    go('asking');
  };

  useEffect(() => {
    if (phase === 'asking') yes.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (disabled) release();
  }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0) return; // main button only (jsdom leaves it undefined)
    viaKey.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    press();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!isHoldKey(e.key)) return;
    e.preventDefault();
    viaKey.current = true;
    if (!e.repeat) press();
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!isHoldKey(e.key)) return;
    e.preventDefault();
    release();
    setTimeout(() => {
      viaKey.current = false;
    }, 0);
  };
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    // A click with no pointer press and no held key: assistive technology activated
    // the button. Ask in a second step instead of requiring a hold.
    if (e.detail === 0 && !viaKey.current && phaseRef.current === 'idle') ask();
  };

  const cancelAsk = () => {
    go('idle');
    setTimeout(() => button.current?.focus(), 0);
  };

  if (phase === 'asking') {
    return (
      <div className="sela-hold-ask" role="group" aria-labelledby={promptId} onKeyDown={(e) => e.key === 'Escape' && cancelAsk()}>
        <span id={promptId} className="sela-hold-ask__prompt">{prompt}</span>
        <span className="sela-hold-ask__actions">
          <button
            ref={yes}
            type="button"
            className={`sela-btn sela-btn--${variant}`}
            disabled={disabled}
            onClick={() => {
              go('idle');
              complete();
            }}
          >
            {confirmLabel}
          </button>
          <button type="button" className="sela-btn sela-btn--secondary" onClick={cancelAsk}>Cancel</button>
        </span>
      </div>
    );
  }

  const hintText = hint === 'done' ? doneHint
    : disabled ? disabledHint
    : hint === 'holding' ? 'Keep holding'
    : hint === 'early' ? 'Let go too soon. Hold until the bar fills'
    : 'Press and hold to confirm. Space or Enter works too';

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`sela-btn sela-btn--${variant} sela-hold__button`}
        disabled={disabled}
        data-phase={phase}
        aria-describedby={hintId}
        onPointerDown={onPointerDown}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={release}
        onClick={onClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span ref={fill} className="sela-hold__fill" aria-hidden="true" />
        <span className="sela-hold__label">{children}</span>
      </button>
      <span id={hintId} className="sela-hold__hint" role="status">{hintText}</span>
      <button type="button" className="sela-btn sela-btn--quiet sela-hold__alt" disabled={disabled} onClick={ask}>
        Confirm in two steps
      </button>
    </>
  );
}
