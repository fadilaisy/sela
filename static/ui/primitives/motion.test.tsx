import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextProgress, useFlip, type ProgressState } from '../motion.ts';
import { CrossFade } from './CrossFade.tsx';
import { CountUp } from './CountUp.tsx';
import { HoldToConfirm } from './HoldToConfirm.tsx';
import { Money } from './Money.tsx';
import { SegmentedControl } from './SegmentedControl.tsx';

/** jsdom has no matchMedia; tests opt in to "motion allowed" or "reduce". */
function setMotion(pref: 'allowed' | 'reduce') {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: pref === 'reduce' && query.includes('reduce'),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }),
  });
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
  vi.useRealTimers();
});

describe('HoldToConfirm', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  function setup(disabled = false) {
    const onConfirm = vi.fn();
    render(
      <HoldToConfirm onConfirm={onConfirm} disabled={disabled} prompt="Apply 6 changes to Jira now?" confirmLabel="Yes, apply to Jira">
        Confirm and apply
      </HoldToConfirm>,
    );
    return { onConfirm, button: screen.getByRole('button', { name: 'Confirm and apply' }) };
  }
  const flush = () => act(async () => {
    await Promise.resolve();
  });

  it('cancels when released early and fires only after the full hold', async () => {
    const { onConfirm, button } = setup();
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(600));
    fireEvent.pointerUp(button, { pointerId: 1 });
    act(() => void vi.advanceTimersByTime(3000));
    await flush();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toMatch(/Let go too soon/);

    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(1199));
    await flush();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Keep holding');
    act(() => void vi.advanceTimersByTime(1));
    await flush();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('resumes from where a drained hold was, not from zero', async () => {
    const { onConfirm, button } = setup();
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(800)); // 2/3 full
    fireEvent.pointerUp(button, { pointerId: 1 });
    act(() => void vi.advanceTimersByTime(100)); // drains 4x: 400ms of fill lost
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(799));
    await flush();
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    await flush();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('holds from the keyboard with Space or Enter; key repeat does not restart it', async () => {
    const { onConfirm, button } = setup();
    button.focus();
    fireEvent.keyDown(button, { key: ' ' });
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.keyDown(button, { key: ' ', repeat: true });
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.keyUp(button, { key: ' ' });
    act(() => void vi.advanceTimersByTime(2000));
    await flush();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.keyDown(button, { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(1200));
    await flush();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('asks in a second explicit step when a screen reader activates it', async () => {
    const { onConfirm, button } = setup();
    fireEvent.click(button, { detail: 0 });
    const group = screen.getByRole('group', { name: 'Apply 6 changes to Jira now?' });
    const yes = within(group).getByRole('button', { name: 'Yes, apply to Jira' });
    expect(document.activeElement).toBe(yes);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(yes);
    await flush();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('offers the two-step confirm as a button, and Cancel returns to the hold button', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm in two steps' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm and apply' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does nothing while disabled', async () => {
    const { onConfirm, button } = setup(true);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    fireEvent.keyDown(button, { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(3000));
    await flush();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('CountUp', () => {
  function Harness({ to, money }: { to: number; money?: boolean }) {
    return money ? <Money value={{ currency: 'USD', minor: to }} animate /> : <CountUp value={to} />;
  }

  it('counts through in-between figures and ends on the exact value', () => {
    setMotion('allowed');
    vi.useFakeTimers({ toFake: ['setTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
    const { container, rerender } = render(<Harness to={0} money />);
    const text = () => container.textContent;
    expect(text()).toBe('$0');
    rerender(<Harness to={20000} money />);
    act(() => void vi.advanceTimersByTime(100));
    const mid = text()!;
    expect(mid).not.toBe('$0');
    expect(mid).not.toBe('$200');
    expect(mid).toMatch(/^\$\d+$/); // whole dollars only, no cents flashing by
    act(() => void vi.advanceTimersByTime(400));
    expect(text()).toBe('$200');
  });

  it('continues from the current figure when the value changes mid-count', () => {
    setMotion('allowed');
    vi.useFakeTimers({ toFake: ['setTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
    const { container, rerender } = render(<Harness to={0} />);
    rerender(<Harness to={200} />);
    act(() => void vi.advanceTimersByTime(100));
    const mid = Number(container.textContent);
    expect(mid).toBeGreaterThan(50);
    rerender(<Harness to={50} />);
    act(() => void vi.advanceTimersByTime(32));
    const next = Number(container.textContent);
    // Counts down from where it was (no snap to 0 or to the old target).
    expect(next).toBeGreaterThan(50);
    expect(next).toBeLessThanOrEqual(mid);
    act(() => void vi.advanceTimersByTime(400));
    expect(container.textContent).toBe('50');
  });

  it('jumps straight to the new value with prefers-reduced-motion', () => {
    setMotion('reduce');
    const { container, rerender } = render(<Harness to={0} money />);
    rerender(<Harness to={20000} money />);
    expect(container.textContent).toBe('$200');
  });

  it('counts up from `from` on arrival after its stagger and ends exact', () => {
    setMotion('allowed');
    vi.useFakeTimers({ toFake: ['setTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
    const { container } = render(<CountUp value={5} from={0} delay={60} duration={350} format={(n) => `${n}/5`} />);
    expect(container.textContent).toBe('0/5');
    act(() => void vi.advanceTimersByTime(48));
    expect(container.textContent).toBe('0/5'); // still inside the 60ms stagger
    act(() => void vi.advanceTimersByTime(600));
    expect(container.textContent).toBe('5/5');
  });

  it('shows the arrival value at once with prefers-reduced-motion', () => {
    setMotion('reduce');
    const { container } = render(<CountUp value={5} from={0} delay={60} format={(n) => `${n}/5`} />);
    expect(container.textContent).toBe('5/5');
  });
});

describe('useFlip', () => {
  function List({ keys }: { keys: string[] }) {
    const ref = useRef<HTMLUListElement>(null);
    useFlip(ref, keys.join());
    return (
      <ul ref={ref} className="sela-flip">
        {keys.map((k) => <li key={k} data-flip-key={k}>{k}</li>)}
      </ul>
    );
  }
  const animate = vi.fn(() => ({ cancel() {}, onfinish: null, oncancel: null }) as unknown as Animation);

  beforeEach(() => {
    animate.mockClear();
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });
  });
  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });

  it('fades new rows in when motion is allowed', () => {
    setMotion('allowed');
    const { rerender } = render(<List keys={['a', 'b']} />);
    expect(animate).not.toHaveBeenCalled(); // nothing moves on first paint
    rerender(<List keys={['a', 'b', 'c']} />);
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it('changes instantly under prefers-reduced-motion: no FLIP, no fades', () => {
    setMotion('reduce');
    const { rerender, container } = render(<List keys={['a', 'b']} />);
    rerender(<List keys={['b', 'c']} />);
    expect(animate).not.toHaveBeenCalled();
    expect(container.textContent).toBe('bc'); // the removed row is gone at once
  });
});

describe('SegmentedControl with the sliding pill', () => {
  function Days() {
    const [v, setV] = useState<'mon' | 'tue' | 'wed'>('tue');
    return (
      <SegmentedControl
        label="Forecast from"
        value={v}
        onChange={setV}
        options={[
          { value: 'mon', label: 'Mon' },
          { value: 'tue', label: 'Tue' },
          { value: 'wed', label: 'Wed' },
        ]}
      />
    );
  }

  it('stays keyboard operable: one tab stop, arrows move and select, Home/End jump', async () => {
    setMotion('allowed');
    const user = userEvent.setup();
    render(<Days />);
    const group = screen.getByRole('radiogroup', { name: 'Forecast from' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3); // the pill is decoration, not an option
    expect(group.querySelector('.sela-seg__pill')!.getAttribute('aria-hidden')).toBe('true');
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[1]]);

    radios[1].focus();
    await user.keyboard('{ArrowRight}');
    expect(radios[2].getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(radios[2]);
    await user.keyboard('{Home}');
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{End}');
    expect(radios[2].getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{ArrowRight}');
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(radios[0]);
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[0]]);
  });
});

describe('nextProgress (connected progress)', () => {
  it('finishes one step before the next starts, in order', () => {
    let s: ProgressState[] = ['done', 'current', 'todo', 'todo'];
    const target: ProgressState[] = ['done', 'done', 'done', 'done'];
    const seen: string[] = [];
    for (let next = nextProgress(s, target); next; next = nextProgress(s, target)) {
      s = next;
      seen.push(s.join());
    }
    expect(seen).toEqual(['done,done,todo,todo', 'done,done,current,todo', 'done,done,done,todo', 'done,done,done,current', 'done,done,done,done']);
  });

  it('jumps straight to the target when progress went back', () => {
    expect(nextProgress(['done', 'done', 'current', 'todo'], ['done', 'current', 'todo', 'todo'])).toEqual(['done', 'current', 'todo', 'todo']);
    expect(nextProgress(['done', 'done'], ['done', 'done'])).toBeNull();
  });
});

describe('CrossFade', () => {
  it('keeps a hidden, inert copy of the old state for one fade, then drops it', () => {
    setMotion('allowed');
    vi.useFakeTimers();
    const { container, rerender } = render(<CrossFade k="waiting"><p>No offer yet</p></CrossFade>);
    rerender(<CrossFade k="offer"><p>Offer 2</p></CrossFade>);
    const ghost = container.querySelector('.sela-swap__out')!;
    expect(ghost.textContent).toBe('No offer yet');
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.hasAttribute('inert')).toBe(true);
    expect(screen.getByText('Offer 2').parentElement!.className).toContain('sela-swap__in');
    act(() => void vi.advanceTimersByTime(400));
    expect(container.querySelector('.sela-swap__out')).toBeNull();
  });

  it('swaps at once under prefers-reduced-motion', () => {
    setMotion('reduce');
    const { container, rerender } = render(<CrossFade k="waiting"><p>No offer yet</p></CrossFade>);
    rerender(<CrossFade k="offer"><p>Offer 2</p></CrossFade>);
    expect(container.textContent).toBe('Offer 2');
  });
});
