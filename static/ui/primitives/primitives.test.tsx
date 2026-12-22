import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Money } from './Money.tsx';
import { Stepper } from './Stepper.tsx';
import { moneyStat, VerifiedHero, verifiedSub } from './VerifiedHero.tsx';

describe('Stepper', () => {
  const steps = [
    { key: 'a', label: 'Request', icon: 'request' as const, state: 'done' as const, onSelect: () => {} },
    { key: 'b', label: 'What-if', icon: 'compare' as const, state: 'done' as const, onSelect: () => {} },
    { key: 'c', label: 'Offer', icon: 'offer' as const, state: 'current' as const },
    { key: 'd', label: 'Confirm', icon: 'confirm' as const, state: 'todo' as const, onSelect: () => {} },
    { key: 'e', label: 'Done', icon: 'done' as const, state: 'todo' as const },
  ];

  it('keeps nav semantics and shows one "Step n of m · label" line, with the current icon, above the track', () => {
    render(<Stepper steps={steps} />);
    const nav = screen.getByRole('navigation', { name: 'Stage' });
    const items = within(nav).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    const current = nav.querySelector('[aria-current="step"]')!;
    expect(current.querySelector('.sela-stepper__label')!.textContent).toBe('Offer');
    const summary = nav.querySelector('.sela-stepper__summary')!;
    expect(summary.textContent).toBe('Step 3 of 5 · Offer');
    expect(summary.getAttribute('aria-hidden')).toBe('true');
    expect(summary.querySelector('.sela-stepper__count')!.textContent).toBe('Step 3 of 5');
    expect(summary.querySelector('.sela-stepper__now')!.textContent).toBe('Offer');
    // The current stage icon comes first, before the text.
    expect(summary.firstElementChild!.matches('svg.sela-stage-icon')).toBe(true);
    expect(nav.querySelectorAll('.sela-stepper__summary')).toHaveLength(1);
    // Every step stays its own link or button with an accessible name (a track segment on phone).
    expect(within(nav).getByRole('button', { name: 'Request (done)' })).toBeTruthy();
    expect(within(nav).getByRole('button', { name: 'Confirm' })).toBeTruthy();
    // The track is decoration; the list carries the steps.
    expect(nav.querySelector('.sela-stepper__track')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws a line icon (18px, stroke 1.75, currentColor) in every circle instead of a number', () => {
    render(<Stepper steps={steps} label="Icons" />);
    const nav = screen.getByRole('navigation', { name: 'Icons' });
    const nums = Array.from(nav.querySelectorAll('.sela-stepper__num'));
    expect(nums).toHaveLength(5);
    for (const n of nums) {
      const svg = n.querySelector('svg')!;
      expect(svg).toBeTruthy();
      expect(svg.getAttribute('width')).toBe('18');
      expect(svg.getAttribute('stroke-width')).toBe('1.75');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(n.textContent).toBe('');
    }
    // Done steps keep their icon (tinted by CSS), not a separate check.
    const done = nav.querySelector('.sela-stepper__item--done .sela-stepper__num')!;
    expect(done.querySelector('rect')).toBeTruthy();
  });

  it('fills the track through the current step and the lines before it', () => {
    render(<Stepper steps={steps} label="Fill test" />);
    const nav = screen.getByRole('navigation', { name: 'Fill test' });
    const fill = nav.querySelector<HTMLElement>('.sela-stepper__fill')!;
    // Step 3 of 5: two done + current = 60% of the track.
    expect(fill.style.width).toBe('60%');
    expect(fill.dataset.fraction).toBe('0.6');
    // Desktop: one line between each pair, filled only up to the current step.
    const lines = Array.from(nav.querySelectorAll('.sela-stepper__line'));
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => l.hasAttribute('data-filled'))).toEqual([true, true, false, false]);
  });

  it('leaves the track empty when no step is current (loading)', () => {
    render(<Stepper steps={steps.map((s) => ({ ...s, state: 'todo' as const }))} label="Empty" />);
    const nav = screen.getByRole('navigation', { name: 'Empty' });
    expect(nav.querySelector<HTMLElement>('.sela-stepper__fill')!.style.width).toBe('0%');
  });
});

describe('VerifiedHero', () => {
  it('builds the sub line from the dates and the protected features', () => {
    expect(verifiedSub('2026-12-23', '2026-12-23', ['Payment audit'])).toBe('December 23 holds. Payment audit stays protected.');
    expect(verifiedSub('2026-12-23', '2026-12-23', ['Payment audit', 'Saved filters'])).toBe('December 23 holds. Payment audit and Saved filters stay protected.');
    expect(verifiedSub('2026-12-23', '2026-12-29', [])).toBe('Delivery moves to December 29.');
  });

  it('shows the sentence-case source, the headline as a heading, and the figures it is given', () => {
    render(
      <VerifiedHero
        source="Verified in sample"
        headline="Advanced reports is in."
        sub="December 23 holds."
        stats={[
          moneyStat('charge', 'Extra charge', { currency: 'USD', minor: 20000 }),
          { key: 'deferred', label: 'Features deferred', value: 4 },
          { key: 'verified', label: 'Issues verified', value: 5, format: (n) => `${n}/5` },
        ]}
      />,
    );
    const hero = screen.getByRole('region', { name: 'Advanced reports is in.' });
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toBe('Advanced reports is in.');
    expect(within(hero).getByText('Verified in sample')).toBeTruthy();
    const figures = [...hero.querySelectorAll('.sela-hero__stat')].map((s) => [s.querySelector('dt')!.textContent, s.querySelector('dd')!.textContent]);
    expect(figures).toEqual([['Extra charge', '$200'], ['Features deferred', '4'], ['Issues verified', '5/5']]);
    // One illustration, decorative.
    expect(hero.querySelectorAll('svg.sela-hero__art')).toHaveLength(1);
    expect(hero.querySelector('svg.sela-hero__art')!.getAttribute('aria-hidden')).toBe('true');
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
