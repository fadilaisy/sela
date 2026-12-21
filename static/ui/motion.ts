// Motion helpers for the Custom UIs: plain CSS transitions and the Web Animations
// API, no animation library. Every motion starts at once, eases out, lasts
// 150-350ms and can be interrupted (a new change starts from where the element
// is now). With prefers-reduced-motion, or where the browser can't animate (jsdom),
// state changes are instant: counts jump, nothing slides or moves.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const DUR_FAST = 150;
export const DUR = 250;
export const DUR_SLOW = 350;

/** True when motion is allowed: the browser can tell us and the user did not ask for less. */
export function motionAllowed(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const canAnimate = (el: Element | null | undefined): el is HTMLElement => !!el && typeof (el as HTMLElement).animate === 'function';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * The number to show while `value` changes: counts from what is on screen now to
 * the new value over `duration` ms and always lands on the exact value. A change
 * mid-count starts from the current figure, never snaps back. `from` makes the
 * first paint count up from that figure (an arrival); `delay` staggers it (keep it
 * at 80ms or less per item). Without motion both are ignored: the value shows at once.
 */
export function useCountUp(value: number, duration = 300, { from, delay = 0 }: { from?: number; delay?: number } = {}): number {
  const [initial] = useState(() => (from !== undefined && motionAllowed() ? from : value));
  const [shown, setShown] = useState(initial);
  const shownRef = useRef(initial);
  const delayRef = useRef(delay);
  const frame = useRef<number | null>(null);

  useLayoutEffect(() => {
    const stop = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    const set = (n: number) => {
      shownRef.current = n;
      setShown(n);
    };
    const from = shownRef.current;
    if (from === value) return stop;
    if (!motionAllowed() || typeof requestAnimationFrame !== 'function' || duration <= 0) {
      stop();
      set(value);
      return stop;
    }
    stop();
    // Only the first count waits for its stagger; later changes start at once.
    const wait = delayRef.current;
    delayRef.current = 0;
    let start: number | null = null;
    const step = (now: number) => {
      if (start === null) start = now + wait;
      if (now < start) {
        frame.current = requestAnimationFrame(step);
        return;
      }
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1) {
        frame.current = null;
        set(value);
        return;
      }
      set(from + (value - from) * easeOut(t));
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return stop;
  }, [value, duration]);

  return shown;
}

export type ProgressState = 'done' | 'current' | 'todo' | 'blocked';

const RANK: Record<ProgressState, number> = { todo: 0, current: 1, done: 2, blocked: 2 };

/**
 * One step from `shown` toward `target` for a list of progress steps, in order: the
 * first step that differs moves one notch (todo -> current -> done), so a step
 * finishes before the next one starts. A step that went back (a reload showed less
 * progress) jumps the whole list to `target`. Null when nothing is left to move.
 */
export function nextProgress(shown: ProgressState[], target: ProgressState[]): ProgressState[] | null {
  if (shown.length !== target.length || target.some((t, i) => RANK[t] < RANK[shown[i]])) return [...target];
  const i = shown.findIndex((s, k) => s !== target[k]);
  if (i < 0) return null;
  const next = [...shown];
  next[i] = shown[i] === 'todo' && RANK[target[i]] === 2 ? 'current' : target[i];
  return next;
}

/**
 * Connected progress: the step states to draw while `target` advances. Each step
 * moves one notch every `interval` ms (the first one at once), so a track fills
 * step by step and the last step is reached only at the end. `from` gives where
 * to start on first paint (e.g. the step the previous screen showed). Instant
 * without motion: the target is shown as is.
 */
export function useStepProgress(target: ProgressState[], { from = null, interval = DUR_SLOW }: { from?: ProgressState[] | null; interval?: number } = {}): ProgressState[] {
  const [shown, setShown] = useState<ProgressState[]>(() => (from && from.length === target.length && motionAllowed() ? from : target));
  const shownRef = useRef(shown);
  const key = target.join();

  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const set = (s: ProgressState[]) => {
      shownRef.current = s;
      setShown(s);
    };
    if (!motionAllowed()) {
      if (shownRef.current.join() !== key) set(target);
      return;
    }
    const tick = () => {
      const next = nextProgress(shownRef.current, target);
      if (!next) return;
      set(next);
      timer = setTimeout(tick, interval);
    };
    // A frame first, so the starting state is painted before it moves.
    timer = setTimeout(tick, 16);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [key, interval]); // eslint-disable-line react-hooks/exhaustive-deps

  return shown;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Layout box relative to the container, without transforms (offset* ignore them). */
function boxOf(el: HTMLElement, container: HTMLElement): Box {
  let top = 0;
  let left = 0;
  let node: HTMLElement | null = el;
  while (node && node !== container) {
    top += node.offsetTop;
    left += node.offsetLeft;
    const parent = node.offsetParent as HTMLElement | null;
    if (!parent || !container.contains(parent)) break;
    node = parent;
  }
  return { top, left, width: el.offsetWidth, height: el.offsetHeight };
}

/** Translation a running animation currently applies, so a new move starts from there. */
function currentShift(el: HTMLElement): { x: number; y: number } {
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none') return { x: 0, y: 0 };
  const m = /matrix(3d)?\(([^)]+)\)/.exec(t);
  if (!m) return { x: 0, y: 0 };
  const v = m[2].split(',').map(Number);
  return m[1] ? { x: v[12], y: v[13] } : { x: v[4], y: v[5] };
}

/**
 * FLIP for a list: children marked `data-flip-key` animate from where they were
 * to where they are after `trigger` changes. Kept keys slide, new keys fade and
 * grow in, removed keys fade out where they were. The container must be
 * `position: relative` (the `sela-flip` class sets it).
 */
export function useFlip(ref: RefObject<HTMLElement>, trigger: unknown): void {
  const boxes = useRef(new Map<string, Box>());
  const nodes = useRef(new Map<string, HTMLElement>());

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const animate = motionAllowed();
    const now = new Map<string, HTMLElement>();
    for (const el of Array.from(container.querySelectorAll<HTMLElement>(':scope > [data-flip-key]'))) {
      now.set(el.dataset.flipKey!, el);
    }
    const nextBoxes = new Map<string, Box>();
    for (const [key, el] of now) nextBoxes.set(key, boxOf(el, container));

    if (animate) {
      for (const [key, el] of now) {
        if (!canAnimate(el)) continue;
        const before = boxes.current.get(key);
        const after = nextBoxes.get(key)!;
        if (!before) {
          if (boxes.current.size === 0) continue; // first paint: nothing to move from
          el.animate(
            [{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }],
            { duration: DUR, easing: EASE_OUT },
          );
          continue;
        }
        const shift = currentShift(el);
        const dx = before.left + shift.x - after.left;
        const dy = before.top + shift.y - after.top;
        el.getAnimations?.().forEach((a) => a.cancel());
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
          { duration: DUR, easing: EASE_OUT },
        );
      }
      for (const [key, el] of nodes.current) {
        if (now.has(key) || el.isConnected || !canAnimate(container)) continue;
        const b = boxes.current.get(key);
        if (!b) continue;
        // React already removed it; show the detached node once more, inert, and fade it out.
        el.setAttribute('aria-hidden', 'true');
        el.setAttribute('inert', '');
        el.removeAttribute('data-flip-key');
        Object.assign(el.style, {
          position: 'absolute',
          top: `${b.top}px`,
          left: `${b.left}px`,
          width: `${b.width}px`,
          height: `${b.height}px`,
          margin: '0',
          pointerEvents: 'none',
          zIndex: '0',
        });
        container.appendChild(el);
        const out = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR_FAST, easing: EASE_OUT, fill: 'forwards' });
        out.onfinish = () => el.remove();
        out.oncancel = () => el.remove();
      }
    }
    boxes.current = nextBoxes;
    nodes.current = now;
  }, [ref, trigger]);
}

/**
 * Places an indicator element over the selected item of a group (segmented
 * control, stepper). The indicator moves with a CSS transition, so a new
 * selection mid-move continues from the current position. `from` gives the item
 * to start from on first placement (where the previous screen left it). Returns
 * whether the indicator is in place; until then the item draws its own selected style.
 */
export function useSlidingIndicator(
  track: RefObject<HTMLElement>,
  indicator: RefObject<HTMLElement>,
  target: () => HTMLElement | null,
  trigger: unknown,
  from?: () => HTMLElement | null,
): boolean {
  const [ready, setReady] = useState(false);
  const placed = useRef(false);
  const targetRef = useRef(target);
  targetRef.current = target;

  const place = (el: HTMLElement | null, animate: boolean) => {
    const t = track.current;
    const ind = indicator.current;
    if (!t || !ind) return;
    if (!el) {
      ind.style.opacity = '0';
      return;
    }
    const b = boxOf(el, t);
    if (!animate) ind.style.transition = 'none';
    ind.style.opacity = '1';
    ind.style.width = `${b.width}px`;
    ind.style.height = `${b.height}px`;
    ind.style.transform = `translate(${b.left}px, ${b.top}px)`;
    if (!animate) {
      void ind.offsetWidth; // commit the jump before the transition comes back
      ind.style.transition = '';
    }
  };

  const last = useRef<unknown>(undefined);
  // Every render: a new selection slides; anything else (labels changed width) is
  // followed without animation.
  useLayoutEffect(() => {
    const motion = motionAllowed();
    if (!placed.current) {
      const start = motion && from ? from() : null;
      place(start ?? target(), false);
      if (start && start !== target()) place(target(), true);
      placed.current = true;
      last.current = trigger;
      setReady(true);
      return;
    }
    const moved = !Object.is(last.current, trigger);
    last.current = trigger;
    if (moved) place(target(), motion);
    else if (!indicator.current?.getAnimations?.().length) place(target(), false);
  });

  // Follow size changes (wrapping, font load, bolder selected label) without animating.
  useLayoutEffect(() => {
    const t = track.current;
    if (!t || typeof ResizeObserver !== 'function') return;
    let size = `${t.offsetWidth}x${t.offsetHeight}`;
    const ro = new ResizeObserver(() => {
      const next = `${t.offsetWidth}x${t.offsetHeight}`;
      if (next === size) return;
      size = next;
      place(targetRef.current(), false);
    });
    ro.observe(t);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return ready;
}