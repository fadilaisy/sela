import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Money } from './Money.tsx';
import { Stepper } from './Stepper.tsx';

describe('Stepper', () => {
  const steps = [
    { key: 'a', label: 'Request', state: 'done' as const, onSelect: () => {} },
    { key: 'b', label: 'What-if', state: 'current' as const },
    { key: 'c', label: 'Offer', state: 'todo' as const, onSelect: () => {} },
    { key: 'd', label: 'Confirm', state: 'todo' as const },
  ];

  it('keeps nav semantics and shows one "Step n of m · label" line above the track', () => {
    render(<Stepper steps={steps} />);
    const nav = screen.getByRole('navigation', { name: 'Stage' });
    const items = within(nav).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    const current = nav.querySelector('[aria-current="step"]')!;
    expect(current.querySelector('.sela-stepper__label')!.textContent).toBe('What-if');
    const summary = nav.querySelector('.sela-stepper__summary')!;
    expect(summary.textContent).toBe('Step 2 of 4 · What-if');
    expect(summary.getAttribute('aria-hidden')).toBe('true');
    expect(summary.querySelector('.sela-stepper__count')!.textContent).toBe('Step 2 of 4');
    expect(summary.querySelector('.sela-stepper__now')!.textContent).toBe('What-if');
    expect(nav.querySelectorAll('.sela-stepper__summary')).toHaveLength(1);
    // Every step stays its own link or button with an accessible name (a track segment on phone).
    expect(within(nav).getByRole('button', { name: 'Request (done)' })).toBeTruthy();
    expect(within(nav).getByRole('button', { name: 'Offer' })).toBeTruthy();
    // The track is decoration; the list carries the steps.
    expect(nav.querySelector('.sela-stepper__track')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('fills the track through the current step and the lines before it', () => {
    render(<Stepper steps={steps} label="Fill test" />);
    const nav = screen.getByRole('navigation', { name: 'Fill test' });
    const fill = nav.querySelector<HTMLElement>('.sela-stepper__fill')!;
    // Step 2 of 4: done + current = half the track.
    expect(fill.style.width).toBe('50%');
    expect(fill.dataset.fraction).toBe('0.5');
    // Desktop: one line between each pair, filled only up to the current step.
    const lines = Array.from(nav.querySelectorAll('.sela-stepper__line'));
    expect(lines).toHaveLength(3);
    expect(lines.map((l) => l.hasAttribute('data-filled'))).toEqual([true, false, false]);
  });

  it('leaves the track empty when no step is current (loading)', () => {
    render(<Stepper steps={steps.map((s) => ({ ...s, state: 'todo' as const }))} label="Empty" />);
    const nav = screen.getByRole('navigation', { name: 'Empty' });
    expect(nav.querySelector<HTMLElement>('.sela-stepper__fill')!.style.width).toBe('0%');
  });
});

describe('Money', () => {
  it('uses the mono figure style standalone and Inter tabular figures inline', () => {
    const { container } = render(
      <p>
        <Money value={{ currency: 'USD', minor: 20000 }} />
        <Money value={{ currency: 'USD', minor: 20000 }} inline />
      </p>,
    );
    const [standalone, inline] = Array.from(container.querySelectorAll('span'));
    expect(standalone.className).toBe('sela-money');
    expect(inline.className).toBe('sela-money--inline');
    expect(inline.textContent).toBe('$200');
  });
});
