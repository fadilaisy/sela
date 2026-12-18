import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Money } from './Money.tsx';
import { Stepper } from './Stepper.tsx';

describe('Stepper', () => {
  it('keeps nav semantics and adds the compact "Step n of m" text on the current step', () => {
    render(
      <Stepper
        steps={[
          { key: 'a', label: 'Request', state: 'done', onSelect: () => {} },
          { key: 'b', label: 'What-if', state: 'current' },
          { key: 'c', label: 'Offer', state: 'todo', onSelect: () => {} },
          { key: 'd', label: 'Confirm', state: 'todo' },
        ]}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Stage' });
    const items = within(nav).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    const current = nav.querySelector('[aria-current="step"]')!;
    expect(current.querySelector('.sela-stepper__count')!.textContent).toBe('Step 2 of 4 · ');
    expect(current.querySelector('.sela-stepper__count')!.getAttribute('aria-hidden')).toBe('true');
    expect(current.querySelector('.sela-stepper__label')!.textContent).toBe('What-if');
    // Labels of the other steps stay in the DOM (visually hidden on phone only).
    expect(within(nav).getByRole('button', { name: 'Request (done)' })).toBeTruthy();
    expect(within(nav).getByRole('button', { name: 'Offer' })).toBeTruthy();
    expect(nav.querySelectorAll('.sela-stepper__count')).toHaveLength(1);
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
