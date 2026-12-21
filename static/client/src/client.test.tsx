// Client portal UI tests (SCRUM-85): privacy, stale and expired offers, pending
// never shown as verified, acceptance makes no Jira write, counter, withdraw and
// cancellation, keyboard compare and select.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ClientRequestView, ProviderRequestView } from '../../../src/shared/api.ts';
import type { ClientPortal, SampleScenario, SelaClient } from '../../ui/data/contract.ts';
import { createSampleClient } from '../../ui/data/sample-client.ts';
import { formatMoney } from '../../ui/format.ts';
import { acceptOffer, counterOffer, decisionBlock } from './actions.ts';
import { App } from './App.tsx';

const REQ = 'REQ-ATLAS-1';

async function open(scenario: SampleScenario = 'atlas') {
  const user = userEvent.setup();
  const portal = createSampleClient({ scenario });
  render(<App portal={portal} />);
  await screen.findByRole('heading', { level: 1 });
  return { user, portal };
}

/** Provider-side truth, read in the test only, to know what must never reach the client. */
async function providerView(portal: SelaClient): Promise<ProviderRequestView> {
  const r = await portal.invoke('provider.getWorkspace', { requestId: REQ });
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

async function clientView(portal: SelaClient): Promise<ClientRequestView> {
  const r = await portal.invoke('client.getRequest', { requestId: REQ });
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const pageText = () => document.body.textContent ?? '';

async function goCompare(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Compare with your current plan' }));
  await screen.findByRole('heading', { level: 1, name: 'What changes with this offer' });
}

async function goAccept(user: ReturnType<typeof userEvent.setup>) {
  await goCompare(user);
  await user.click(screen.getByRole('button', { name: 'Accept this option' }));
  await screen.findByRole('heading', { level: 1, name: 'Accept the offer' });
}

/** Strings that exist only in the provider view: issue keys, skills, hours, rates, costs, notes. */
function forbiddenFor(view: ProviderRequestView): (string | RegExp)[] {
  const prices = new Set(
    view.revisions.flatMap((r) => r.options.map((o) => (o.customerPrice ? formatMoney(o.customerPrice) : ''))),
  );
  const plan = view.capacityPlan!;
  const money = [
    ...Object.values(plan.rates).flatMap((m) => (m ? [formatMoney(m)] : [])),
    ...view.revisions.flatMap((r) => r.options.flatMap((o) => (o.addedCost ? [formatMoney(o.addedCost)] : []))),
  ].filter((m) => !prices.has(m));
  return [
    /\bAT-\d+\b/,
    new RegExp(`\\b${view.baseline.projectKey}-`),
    ...plan.skills.map((s) => new RegExp(`\\b${s}\\b`, 'i')),
    /\bhours?\b/i,
    /\d\s?h\b/,
    /\brate\b/i,
    /\bmargin\b/i,
    /\binternal\b/i,
    /\bcost\b/i,
    /\bdeficit\b/i,
    ...money,
    ...plan.internalNotes,
    ...view.revisions.flatMap((r) => r.internalNotes),
  ];
}

function expectNoInternalData(view: ProviderRequestView) {
  const text = pageText();
  const html = document.body.innerHTML;
  for (const f of forbiddenFor(view)) {
    if (typeof f === 'string') {
      expect(text, `text contains ${f}`).not.toContain(f);
    } else {
      expect(text, `text matches ${f}`).not.toMatch(f);
    }
  }
  // Issue keys must not hide in attributes either.
  expect(html).not.toMatch(/\bAT-\d+\b/);
}

describe('privacy (F8, F10, T7, T10)', () => {
  it.each<SampleScenario>(['atlas', 'two-options', 'expired'])('shows no rate, hour, internal cost or issue key in %s', async (scenario) => {
    const { user, portal } = await open(scenario);
    const view = await providerView(portal);
    expectNoInternalData(view);
    if (scenario !== 'expired') {
      await goCompare(user);
      expectNoInternalData(view);
      await user.click(screen.getByRole('button', { name: 'Accept this option' }));
      await screen.findByRole('heading', { level: 1, name: 'Accept the offer' });
      expectNoInternalData(view);
    }
  });

  it.each<SampleScenario>(['waiting', 'accepted', 'confirmed', 'verified'])('shows no internal data in %s', async (scenario) => {
    const { portal } = await open(scenario);
    expectNoInternalData(await providerView(portal));
  });

  it('client screens never import provider views or fixtures', () => {
    // vite-node provides __dirname; import.meta.url is not a file URL under jsdom.
    const root = __dirname;
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/src\/fixtures\//);
      expect(src, f).not.toMatch(/ProviderRequestView|CapacityPlan|OfferRevision/);
      expect(src, f).not.toMatch(/ui\/data\/model\.ts|ui\/data\/index\.ts/);
      // Only the data module may load the sample, and only lazily.
      if (!f.endsWith('data.ts')) expect(src, f).not.toMatch(/sample-client/);
      else expect(src).not.toMatch(/^import .*sample-client/m);
    }
  });
});

describe('stale and expired offers cannot be submitted (N4, T12)', () => {
  it('disables accept and counter on an expired offer, with the reason', async () => {
    await open('expired');
    expect(title()).toBe('Advanced reports');
    expect(screen.getByText('Offer expired')).toBeTruthy();
    const accept = screen.getByRole('button', { name: 'Accept offer' }) as HTMLButtonElement;
    const counter = screen.getByRole('button', { name: 'Ask for a new offer' }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    expect(counter.disabled).toBe(true);
    const reason = document.getElementById(accept.getAttribute('aria-describedby')!)!;
    expect(reason.textContent).toContain('This offer expired on Dec 18');
    expect(screen.getByText('Was valid until')).toBeTruthy();
  });

  it('shows the out-of-date offer when the server refuses the acceptance, and never as accepted', async () => {
    const { user, portal } = await open('stale');
    await goAccept(user);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Accept offer' }));
    await screen.findByRole('heading', { level: 2, name: 'This offer is out of date' });
    expect(screen.getByText('Offer out of date')).toBeTruthy();
    const accept = screen.getByRole('button', { name: 'Accept offer' }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    expect(document.getElementById(accept.getAttribute('aria-describedby')!)!.textContent).toContain("You can't accept it");
    expect((screen.getByRole('button', { name: 'Ask for a new offer' }) as HTMLButtonElement).disabled).toBe(true);
    expect(pageText()).not.toMatch(/You accepted/);
    const provider = await providerView(portal);
    expect(provider.consents.some((c) => c.action === 'accept')).toBe(false);
  });

  it('the accept and counter handlers refuse a stale or expired offer without calling the server', async () => {
    const portal = createSampleClient({ scenario: 'expired' });
    const view = await clientView(portal);
    const invoke = vi.fn(portal.invoke);
    const spy: ClientPortal = { ...portal, invoke: invoke as ClientPortal['invoke'] };
    const now = portal.now();
    const option = view.offer!.options[0].optionId;

    const expired = await acceptOffer(spy, view, option, { consented: true, now, staleRevisionId: null });
    expect(expired).toMatchObject({ ok: false, kind: 'refused' });
    const stale = await acceptOffer(spy, { ...view, offer: { ...view.offer!, validUntil: null } }, option, {
      consented: true,
      now,
      staleRevisionId: view.offer!.revisionId,
    });
    expect(stale).toMatchObject({ ok: false, kind: 'refused' });
    const counter = await counterOffer(spy, view, { addLocks: [], budget: null, laterDate: null, note: 'Please keep Saved filters' }, { now, staleRevisionId: null });
    expect(counter).toMatchObject({ ok: false, kind: 'refused' });
    const unconsented = await acceptOffer(spy, { ...view, offer: { ...view.offer!, validUntil: null } }, option, {
      consented: false,
      now,
      staleRevisionId: null,
    });
    expect(unconsented).toMatchObject({ ok: false, kind: 'refused' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('treats a Stale or Expired revision state as blocked even without a clock check', () => {
    const offer = { revisionId: 'R', version: 1, currency: 'USD', validUntil: null, options: [] };
    expect(decisionBlock({ ...offer, state: 'Stale' }, '2026-12-19T09:00:00-05:00', null)?.kind).toBe('stale');
    expect(decisionBlock({ ...offer, state: 'Expired' }, '2026-12-19T09:00:00-05:00', null)?.kind).toBe('expired');
    expect(decisionBlock({ ...offer, state: 'Published' }, '2026-12-19T09:00:00-05:00', null)).toBeNull();
  });
});

describe('acceptance, pending and verified (F6, F13, F14)', () => {
  it('accepts with explicit consent and records no Jira write', async () => {
    const { user, portal } = await open('atlas');
    const before = await providerView(portal);
    await goAccept(user);
    const accept = screen.getByRole('button', { name: 'Accept offer' }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    const consent = screen.getByRole('checkbox');
    expect(consent.closest('label')!.textContent).toBe(
      'I agree to add $0 to the fixed price and move Usage insights, Bulk import, Custom themes and Email digests to the Next release.',
    );
    const summary = screen.getByLabelText('What you accept');
    expect(summary.textContent).toContain('Advanced reports');
    expect(summary.textContent).toContain('Dec 23');
    await user.click(consent);
    await user.click(accept);
    await screen.findByRole('heading', { level: 1, name: 'Waiting for provider confirmation' });

    const ops = portal.sample!.calls;
    // Everything after the acceptance is the client app's own traffic: client.* only.
    const sinceAccept = ops.slice(ops.indexOf('client.acceptOption'));
    expect(sinceAccept.length).toBeGreaterThan(0);
    expect(sinceAccept.filter((op) => !op.startsWith('client.'))).toEqual([]);
    expect(ops).not.toContain('provider.applyChangeSet');
    expect(ops).not.toContain('provider.confirmOption');
    expect(portal.sample!.writes).toBe(0);
    const after = await providerView(portal);
    expect(after.execution).toBeNull();
    expect(after.baseline.issues).toEqual(before.baseline.issues);
    expect(after.revisions[0].state).toBe('Accepted');
    expect(after.consents.filter((c) => c.action === 'confirm')).toEqual([]);
  });

  it('shows the provider confirmation in its own card, pending in the stage tint, never "verified"', async () => {
    await open('accepted');
    expect(title()).toBe('Waiting for provider confirmation');
    const decision = screen.getByRole('region', { name: 'Your decision' });
    const provider = screen.getByRole('region', { name: 'Provider confirmation' });
    expect(decision).not.toBe(provider);
    expect(decision.contains(provider)).toBe(false);
    expect(within(provider).getAllByText('Waiting for provider confirmation')[0].className).toContain('sela-pill--pending');
    expect(pageText()).not.toMatch(/verif/i);
    expect(document.querySelector('.sela-pill--success, .sela-notice--success')).toBeNull();
  });

  it('pending resolution stays neutral until checked', async () => {
    const { user } = await open('confirmed');
    expect(title()).toBe('Updating your plan');
    const provider = screen.getByRole('region', { name: 'Provider confirmation' });
    expect(within(provider).getByText('Confirmed, not checked yet').className).toContain('sela-pill--pending');
    expect(pageText()).not.toMatch(/verif/i);
    expect(document.querySelector('.sela-pill--success, .sela-notice--success')).toBeNull();

    // Sample stand-in for the provider: apply and check, then "Verified" appears.
    await user.click(screen.getByRole('button', { name: 'Play the provider: update the plan' }));
    await screen.findByRole('heading', { level: 1, name: 'Advanced reports is in the Launch Dec 23 launch' });
    const done = within(screen.getByRole('region', { name: 'Provider confirmation' })).getByText('Sample changes applied');
    expect(done.className).toContain('sela-pill--success');
  });

  it('labels a checked sample result without claiming Jira verification', async () => {
    await open('verified');
    expect(screen.getAllByText('Sample changes applied').length).toBeGreaterThan(0);
    expect(screen.queryByText('Verified in Jira')).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Your plan now' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask to cancel' })).toBeNull();
  });
});

describe('counter, withdraw and cancellation', () => {
  it('protecting a feature an option moves turns accept into a counter with a message', async () => {
    const { user, portal } = await open('two-options');
    const view = await clientView(portal);
    const moved = view.offer!.options[0].deferred[0];
    await goCompare(user);
    await user.click(screen.getByRole('button', { name: `Protect ${moved.name}` }));
    expect(screen.getByRole('button', { name: `Protect ${moved.name}` }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByRole('button', { name: 'Accept this option' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(`This option moves ${moved.name}`)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Ask for a new offer' }));
    await screen.findByRole('heading', { level: 1, name: 'Ask for a new offer' });
    expect(screen.getByText(`Protected: ${moved.name}`)).toBeTruthy();
    await user.type(screen.getByLabelText('Note for your provider'), 'Support uses it every day.');
    await user.click(screen.getByRole('button', { name: 'Send to provider' }));
    await screen.findByRole('heading', { level: 2, name: 'You asked for a new offer' });

    const provider = await providerView(portal);
    const counter = provider.consents.at(-1)!;
    expect(counter.action).toBe('counter');
    expect(counter.counter).toEqual({ addLocks: [moved.deliverableId], budget: null, laterDate: null, note: 'Support uses it every day.' });
    expect(provider.request.state).toBe('Estimating');
    expect(portal.sample!.writes).toBe(0);
  });

  it('withdraws before acceptance and keeps the current plan', async () => {
    const { user, portal } = await open('atlas');
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await screen.findByRole('heading', { level: 2, name: 'Withdraw this request?' });
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await screen.findByRole('heading', { level: 2, name: 'You withdrew this request' });
    expect(screen.getByText('Withdrawn')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Withdraw request|Compare/ })).toBeNull();
    expect((await providerView(portal)).request.state).toBe('Withdrawn');
  });

  it('after acceptance, withdraw becomes a reviewed cancellation request (D5)', async () => {
    const { user, portal } = await open('accepted');
    await user.click(screen.getByRole('button', { name: 'Ask to cancel' }));
    await screen.findByRole('heading', { level: 2, name: 'Ask to cancel your acceptance?' });
    await user.click(screen.getByRole('button', { name: 'Send cancellation request' }));
    expect(screen.getByRole('alert').textContent).toContain('Say why');
    await user.type(screen.getByLabelText('Why do you want to cancel?'), 'Budget was cut.');
    await user.click(screen.getByRole('button', { name: 'Send cancellation request' }));
    await screen.findByText('Cancellation requested');
    expect(portal.sample!.calls).toContain('client.requestCancellation');
    expect(portal.sample!.calls).not.toContain('client.withdraw');
    const provider = (await providerView(portal)) as ProviderRequestView & { consentAudit?: { cancellationRequests: unknown[] } };
    expect(provider.consentAudit?.cancellationRequests).toHaveLength(1);
    expect(provider.request.state).toBe('Negotiating');
  });
});

describe('keyboard compare and select', () => {
  it('moves between options with the arrow keys and accepts without a mouse', async () => {
    const { user, portal } = await open('two-options');
    const view = await clientView(portal);
    const [first, second] = view.offer!.options;
    await goCompare(user);
    const group = screen.getByRole('radiogroup', { name: 'Choose one of 2 options' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[0]]);
    expect(radios[0].textContent).toContain(formatMoney(first.customerPrice));
    expect(radios[1].textContent).toContain(formatMoney(second.customerPrice));
    expect(radios[0].textContent).toContain('Answer by Dec 20');
    expect(radios[0].textContent).toContain('Delivered Dec 23');

    radios[0].focus();
    await user.keyboard('{ArrowRight}');
    const now = within(group).getAllByRole('radio');
    expect(now[1].getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(now[1]);
    expect(now.filter((r) => r.tabIndex === 0)).toEqual([now[1]]);
    expect(screen.getByRole('table').getAttribute('aria-label')).toContain(second.label);
    await user.keyboard('{Home}');
    expect(within(group).getAllByRole('radio')[0].getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{End}');
    expect(within(group).getAllByRole('radio')[1].getAttribute('aria-checked')).toBe('true');

    // Protect toggles are real buttons in the tab order.
    const toggle = screen.getAllByRole('button', { name: /^Protect / })[0];
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    await user.keyboard(' ');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    screen.getByRole('button', { name: 'Accept this option' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { level: 1, name: 'Accept the offer' });
    expect(screen.getByRole('heading', { level: 2, name: second.label })).toBeTruthy();
    screen.getByRole('checkbox').focus();
    await user.keyboard(' ');
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Accept offer' }));
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { level: 1, name: 'Waiting for provider confirmation' });
    expect(screen.getByRole('region', { name: 'Your decision' }).textContent).toContain(second.label);
    await waitFor(() => expect(portal.sample!.calls).toContain('client.acceptOption'));
    const provider = await providerView(portal);
    expect(provider.consents.find((c) => c.action === 'accept')?.optionId).toBe(second.optionId);
  });
});
