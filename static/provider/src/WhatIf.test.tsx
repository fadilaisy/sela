import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createSampleClient } from '../../ui/data/sample-client.ts';
import type { SampleScenario } from '../../ui/data/contract.ts';
import { formatMoney } from '../../ui/format.ts';
import { App } from './App.tsx';

async function openWhatIf(scenario: SampleScenario = 'atlas') {
  const user = userEvent.setup();
  render(<App client={createSampleClient({ scenario })} initialScreen="whatif" />);
  await screen.findByRole('heading', { level: 1, name: 'Advanced reports request' });
  return user;
}

const dayGroup = () => screen.getByRole('radiogroup', { name: 'Forecast from' });
const checkedDay = () => within(dayGroup()).getByRole('radio', { checked: true });
const compare = () => screen.getByRole('region', { name: /^Compare options for/ });
const optionCards = () => within(compare()).getAllByRole('button');
const expiry = () => screen.getByLabelText('Offer valid until') as HTMLInputElement;

describe('P2 what-if workspace', () => {
  it('shows the sample badge and opens on the sample day, Dec 19, at $200', async () => {
    await openWhatIf();
    expect(screen.getByText('Sample data')).toBeTruthy();
    expect(checkedDay().textContent).toContain('Sat, Dec 19');
    expect(compare().querySelector('h2')!.textContent).toBe('Compare options for Sat, Dec 19');
    expect(optionCards()[0].textContent).toContain('$200');
  });

  it('sets numbers in running sentences in Inter tabular figures, not mono', async () => {
    await openWhatIf();
    const hours = screen.getByText('16 backend + 8 frontend h');
    expect(hours.className).toBe('sela-tnum');
  });

  it('changes the decision day from the keyboard and updates the forecast', async () => {
    const user = await openWhatIf();
    checkedDay().focus();
    await user.keyboard('{ArrowLeft}');
    expect(checkedDay().textContent).toContain('Fri, Dec 18');
    expect(document.activeElement).toBe(checkedDay());
    expect(compare().querySelector('h2')!.textContent).toBe('Compare options for Fri, Dec 18');
    expect(optionCards()[0].textContent).toContain('$0');
    expect(optionCards()[0].textContent).toContain('Usage insights, Bulk import, Custom themes and Email digests');

    await user.keyboard('{End}');
    expect(checkedDay().textContent).toContain('Wed, Dec 23');
    await user.keyboard('{Home}');
    expect(checkedDay().textContent).toContain('Tue, Dec 15');
    await user.keyboard('{ArrowRight}');
    expect(checkedDay().textContent).toContain('Wed, Dec 16');
    // Only the checked day is in the tab order.
    const tabbable = within(dayGroup()).getAllByRole('radio').filter((r) => r.tabIndex === 0);
    expect(tabbable).toEqual([checkedDay()]);
  });

  it('re-solves when a feature is locked', async () => {
    const user = await openWhatIf();
    expect(optionCards()[0].textContent).toContain('Saved filters');
    const lock = screen.getByRole('button', { name: 'Lock Saved filters' });
    expect(lock.getAttribute('aria-pressed')).toBe('false');
    await user.click(lock);
    expect(screen.getByRole('button', { name: 'Lock Saved filters' }).getAttribute('aria-pressed')).toBe('true');
    for (const card of optionCards()) expect(card.textContent).not.toContain('Saved filters');
    expect(screen.getByText('Run 2 · Sat, Dec 19')).toBeTruthy();
    // The client's protected item cannot be unlocked here.
    expect(screen.getByRole('button', { name: 'Lock Payment audit' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('rewinds to the previous inputs and their exact results', async () => {
    const user = await openWhatIf();
    const rewind = screen.getByRole('button', { name: 'Rewind' });
    expect((rewind as HTMLButtonElement).disabled).toBe(true);
    const before = compare().textContent;

    await user.click(screen.getByRole('button', { name: 'Lock Saved filters' }));
    const locked = compare().textContent;
    expect(locked).not.toBe(before);
    checkedDay().focus();
    await user.keyboard('{ArrowLeft}');
    expect(checkedDay().textContent).toContain('Fri, Dec 18');

    await user.click(screen.getAllByRole('button', { name: 'Rewind' })[0]);
    expect(checkedDay().textContent).toContain('Sat, Dec 19');
    expect(compare().textContent).toBe(locked);
    expect(screen.getByRole('button', { name: 'Lock Saved filters' }).getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getAllByRole('button', { name: 'Rewind' })[0]);
    expect(compare().textContent).toBe(before);
    expect(screen.getByRole('button', { name: 'Lock Saved filters' }).getAttribute('aria-pressed')).toBe('false');
    expect((screen.getAllByRole('button', { name: 'Rewind' })[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps the forecast day and the quote expiry independent', async () => {
    const user = await openWhatIf();
    expect(expiry().value).toBe('2026-12-20');
    checkedDay().focus();
    await user.keyboard('{ArrowLeft}');
    expect(checkedDay().textContent).toContain('Fri, Dec 18');
    expect(expiry().value).toBe('2026-12-20');

    fireEvent.change(expiry(), { target: { value: '2026-12-22' } });
    expect(expiry().value).toBe('2026-12-22');
    expect(checkedDay().textContent).toContain('Fri, Dec 18');
    expect(compare().querySelector('h2')!.textContent).toBe('Compare options for Fri, Dec 18');
    // Separate labels: the day group and the expiry field are different controls.
    expect(screen.getByRole('radiogroup', { name: 'Forecast from' })).not.toBe(expiry());
  });

  it('explains hidden money and never shows an amount', async () => {
    await openWhatIf('money-hidden');
    const missing = screen.getByRole('region', { name: 'Missing data' });
    expect(within(missing).getByText('Costs are hidden')).toBeTruthy();
    expect(missing.textContent).toContain('No hourly rate for backend work');
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
    expect(optionCards().length).toBeGreaterThan(0);
    expect(optionCards()[0].textContent).toContain('Hidden');
  });

  it('explains hidden dates and drops the day control', async () => {
    await openWhatIf('dates-hidden');
    expect(screen.getByText('Dates are hidden')).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Forecast from' })).toBeNull();
    expect(screen.getByText(/snapshot only/)).toBeTruthy();
  });

  it('labels capacity-only results', async () => {
    await openWhatIf();
    expect(screen.getByText('Hours only, not staffing')).toBeTruthy();
  });
});

describe('provider flow P1 to P4', () => {
  it('publishes the Dec 19 option, takes Maya’s acceptance and applies it', async () => {
    const user = userEvent.setup();
    render(<App client={createSampleClient()} />);
    await screen.findByRole('heading', { level: 1, name: 'Change requests' });
    expect(screen.getByText('Your Dec 18 offer no longer fits')).toBeTruthy();
    expect(screen.getByText(/4 backend and 2 frontend/).className).toBe('sela-tnum');

    await user.click(screen.getByRole('button', { name: 'Open what-if' }));
    await user.click(screen.getByRole('button', { name: 'Review and publish Option A' }));
    await screen.findByRole('heading', { level: 1, name: 'Publish Option A to Maya' });
    const price = screen.getByLabelText("Maya's price") as HTMLInputElement;
    expect(price.value).toBe('200');
    // The preview is the client view (toClientView): price and expiry, nothing internal.
    const preview = () => screen.getByRole('figure', { name: "Preview of Maya's portal" });
    expect(preview().textContent).toContain('$200');
    expect(preview().textContent).toContain('Answer by Dec 20');
    expect(preview().textContent).not.toMatch(/\bAT-\d+\b|\bbackend\b|\bfrontend\b|\d\s?h\b|internal|\brate\b/i);
    await user.clear(price);
    expect(preview().textContent).toContain('Maya sees no offer until it has a price');
    expect((screen.getByRole('button', { name: 'Publish to Maya' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(price, '250');
    expect(preview().textContent).toContain('$250');
    // Live feedback: an amount that isn't one shows the error while typing; the field stays neutral when valid.
    await user.type(price, 'x');
    expect(price.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(price.getAttribute('aria-describedby')!)!.textContent).toContain('Enter an amount');
    await user.type(price, '{Backspace}');
    expect(price.getAttribute('aria-invalid')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bValid\b/);
    // Publishing is outward (Maya sees it at once): a click is not enough, it takes a hold.
    const publish = screen.getByRole('button', { name: 'Publish to Maya' });
    await user.click(publish);
    expect(screen.getByRole('heading', { level: 1, name: 'Publish Option A to Maya' })).toBeTruthy();
    await user.pointer({ keys: '[MouseLeft>]', target: publish });
    await screen.findByRole('heading', { level: 1, name: 'Offer sent to Maya' }, { timeout: 3000 });
    await user.pointer({ keys: '[/MouseLeft]' });
    await user.click(screen.getByRole('button', { name: 'Maya accepts Option A' }));
    await screen.findByRole('heading', { level: 1, name: 'Confirm Option A for Maya' });
    const apply = screen.getByRole('button', { name: 'Confirm and apply' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    await user.click(screen.getByLabelText(/I have 2 extra backend hours lined up/));
    expect(apply.disabled).toBe(false);
    // The live Jira write is hold-to-confirm: press and keep holding until the bar fills.
    await user.pointer({ keys: '[MouseLeft>]', target: apply });
    await screen.findByRole('heading', { level: 1, name: 'Option A is applied and checked' }, { timeout: 3000 });
    await waitFor(() => expect(screen.getAllByText('Read back, matches').length).toBe(6));
  });

  it('shows the stale state when Jira changes after acceptance', async () => {
    const user = userEvent.setup();
    const client = createSampleClient();
    const r = await client.invoke('provider.getWorkspace', { requestId: 'REQ-ATLAS-1' });
    if (!r.ok) throw new Error();
    const rev = r.data.revisions[0];
    await client.invoke('client.acceptOption', {
      requestId: 'REQ-ATLAS-1', revisionId: rev.revisionId, optionId: rev.options[0].optionId, expectedRevisionState: 'Published',
    });
    render(<App client={client} />);
    await screen.findByRole('heading', { level: 1, name: /^Confirm .* for Maya$/ });
    await user.click(screen.getByRole('button', { name: /Add 4 h to the Payment audit estimate/ }));
    await screen.findByRole('heading', { level: 1, name: /is out of date$/ });
    expect(screen.getByText(/Payment audit \(AT-207\): backend hours left 12 h → 16 h/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Confirm and apply' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the empty and denied states', async () => {
    render(<App client={createSampleClient({ scenario: 'empty' })} />);
    expect(await screen.findByRole('heading', { name: 'No change requests yet' })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try it with sample data' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Change requests' })).toBeTruthy();
  });

  it('shows the denied state', async () => {
    render(<App client={createSampleClient({ scenario: 'denied' })} />);
    expect(await screen.findByRole('heading', { level: 1, name: "You can't open Sela in this project" })).toBeTruthy();
  });
});

/** jsdom has no matchMedia; these tests opt in to "motion allowed" to watch the animation. */
function allowMotion() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    }),
  });
}

async function openAccepted() {
  const client = createSampleClient();
  const r = await client.invoke('provider.getWorkspace', { requestId: 'REQ-ATLAS-1' });
  if (!r.ok) throw new Error();
  const rev = r.data.revisions[0];
  await client.invoke('client.acceptOption', {
    requestId: 'REQ-ATLAS-1', revisionId: rev.revisionId, optionId: rev.options[0].optionId, expectedRevisionState: 'Published',
  });
  render(<App client={client} />);
  await screen.findByRole('heading', { level: 1, name: /^Confirm .* for Maya$/ });
  return client;
}

describe('hold to confirm and the live result', () => {
  afterEach(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('publishes with the screen-reader two-step confirm instead of a hold', async () => {
    const user = userEvent.setup();
    const client = createSampleClient();
    render(<App client={client} />);
    await screen.findByRole('heading', { level: 1, name: 'Change requests' });
    await user.click(screen.getByRole('button', { name: 'Open what-if' }));
    await user.click(screen.getByRole('button', { name: 'Review and publish Option A' }));
    await screen.findByRole('heading', { level: 1, name: 'Publish Option A to Maya' });
    await user.click(screen.getByRole('button', { name: 'Confirm in two steps' }));
    const ask = screen.getByRole('group', { name: /^Publish Option A to Maya now\?/ });
    expect(client.sample!.calls).not.toContain('provider.publishRevision');
    await user.click(within(ask).getByRole('button', { name: 'Yes, publish to Maya' }));
    await screen.findByRole('heading', { level: 1, name: 'Offer sent to Maya' });
    expect(client.sample!.calls).toContain('provider.publishRevision');
  });

  it('plays the check timeline in order after you confirm: applying, checking, verified', async () => {
    allowMotion();
    const user = userEvent.setup();
    await openAccepted();
    const staffing = screen.queryByLabelText(/hours lined up/);
    if (staffing) await user.click(staffing);
    const frames: { steps: string; title: string; hero: boolean; stage: string }[] = [];
    const snap = () => {
      const list = document.querySelector('ol[aria-label="Apply progress"]');
      if (!list) return;
      frames.push({
        steps: [...list.querySelectorAll('.sela-timeline__item')].map((li) => /is-(\w+)/.exec(li.className)![1]).join(','),
        title: screen.getByRole('heading', { level: 1 }).textContent ?? '',
        hero: !!document.querySelector('[data-testid="verified-hero"]'),
        stage: document.querySelector('nav[aria-label="Stage"] [aria-current="step"] .sela-stepper__label')?.textContent ?? '',
      });
    };
    const mo = new MutationObserver(snap);
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    await user.pointer({ keys: '[MouseLeft>]', target: screen.getByRole('button', { name: 'Confirm and apply' }) });
    await screen.findByRole('heading', { level: 1, name: /is applied and checked$/ }, { timeout: 4000 });
    mo.disconnect();
    snap();
    const seen = [...new Set(frames.map((f) => f.steps))];
    expect(seen).toEqual([
      'done,current,todo,todo',
      'done,done,todo,todo',
      'done,done,current,todo',
      'done,done,done,todo',
      'done,done,done,current',
      'done,done,done,done',
    ]);
    // "Applied and checked" (and its green pill) only once the last step is drawn.
    for (const f of frames.filter((f) => f.steps !== 'done,done,done,done')) {
      expect(f.title).toMatch(/^Applying /);
      // Never verified early: no peak-end hero and the stepper stays on Confirm.
      expect(f.hero, f.steps).toBe(false);
      expect(f.stage, f.steps).toBe('Confirm');
    }
    expect(frames.at(-1)!.hero).toBe(true);
    expect(frames.at(-1)!.stage).toBe('Done');
    expect(screen.getAllByText('Read back, matches').length).toBeGreaterThan(0);
    expect(screen.queryByText('Saved, checking')).toBeNull();
  });

  it('shows the result at once with prefers-reduced-motion', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    });
    const user = userEvent.setup();
    await openAccepted();
    const staffing = screen.queryByLabelText(/hours lined up/);
    if (staffing) await user.click(staffing);
    await user.click(screen.getByRole('button', { name: 'Confirm in two steps' }));
    await user.click(screen.getByRole('button', { name: 'Yes, apply to Jira' }));
    await screen.findByRole('heading', { level: 1, name: /is applied and checked$/ });
    expect(document.querySelectorAll('ol[aria-label="Apply progress"] .is-done')).toHaveLength(4);
    // The hero is there at once, static: final figures, no count.
    expect(document.querySelector('[data-stat="verified"] dd')!.textContent).toMatch(/^(\d+)\/\1$/);
  });

  it('has five stages; the confirm form stands on Confirm with no hero', async () => {
    await openAccepted();
    const nav = screen.getByRole('navigation', { name: 'Stage' });
    expect([...nav.querySelectorAll('.sela-stepper__label')].map((l) => l.textContent)).toEqual(['Request', 'What-if', 'Offer', 'Confirm', 'Done']);
    expect(nav.querySelector('[aria-current="step"] .sela-stepper__label')!.textContent).toBe('Confirm');
    expect(nav.querySelector<HTMLElement>('.sela-stepper__fill')!.dataset.fraction).toBe('0.8');
    expect(document.querySelector('[data-testid="verified-hero"]')).toBeNull();
  });

  it('shows the verified hero with figures from the execution and the accepted option', async () => {
    const user = userEvent.setup();
    const client = await openAccepted();
    const staffing = screen.queryByLabelText(/hours lined up/);
    if (staffing) await user.click(staffing);
    await user.click(screen.getByRole('button', { name: 'Confirm in two steps' }));
    await user.click(screen.getByRole('button', { name: 'Yes, apply to Jira' }));
    await screen.findByRole('heading', { level: 1, name: /is applied and checked$/ });
    const r = await client.invoke('provider.getWorkspace', { requestId: 'REQ-ATLAS-1' });
    if (!r.ok) throw new Error();
    const view = r.data;
    const ex = view.execution!;
    expect(ex.state).toBe('Verified');
    const option = view.revisions.find((x) => x.revisionId === ex.revisionId)!.options.find((o) => o.optionId === ex.optionId)!;
    const hero = screen.getByTestId('verified-hero');
    const nav = screen.getByRole('navigation', { name: 'Stage' });
    expect(nav.querySelector('[aria-current="step"] .sela-stepper__label')!.textContent).toBe('Done');
    expect(nav.querySelector<HTMLElement>('.sela-stepper__fill')!.dataset.fraction).toBe('1');
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toBe('Advanced reports is in.');
    expect(within(hero).getByText('Verified in sample')).toBeTruthy();
    expect(hero.querySelector('.sela-hero__sub')!.textContent).toBe('December 23 holds. Payment audit stays protected.');
    const figure = (key: string) => hero.querySelector(`[data-stat="${key}"] dd`)!.textContent;
    const checked = ex.observed.filter((o) => o.matches === true).length;
    expect(figure('charge')).toBe(formatMoney(option.customerPrice!));
    expect(figure('deferred')).toBe(String(option.deferredDeliverableIds.length));
    expect(figure('verified')).toBe(`${checked}/${ex.expectedChanges.length}`);
  });
});
