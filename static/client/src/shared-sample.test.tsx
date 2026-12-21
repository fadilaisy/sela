// SCRUM-92: the provider and client apps side by side on one shared sample. An
// action in one app shows up in the other without a page reload.
import { render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createSampleClient } from '../../ui/data/sample-client.ts';
import { createMemorySampleBus } from '../../ui/data/shared-sample.ts';
import { SampleResetContext } from '../../ui/primitives/index.ts';
import { App as ProviderApp } from '../../provider/src/App.tsx';
import { App as ClientApp } from './App.tsx';

const REQ = 'REQ-ATLAS-1';

function sideBySide() {
  const bus = createMemorySampleBus();
  const provider = createSampleClient({ today: '2026-12-18', store: bus.connect() });
  const portal = createSampleClient({ today: '2026-12-18', store: bus.connect() });
  const p = render(<ProviderApp client={provider} />);
  const c = render(<ClientApp portal={portal} />);
  return { bus, provider, portal, p: within(p.container), c: within(c.container) };
}

describe('provider and client on one shared sample', () => {
  it("Maya's Protect reaches the provider, the provider's offer reaches Maya, and her counter message reaches the provider", async () => {
    const user = userEvent.setup();
    const { bus, provider, p, c } = sideBySide();
    await c.findByRole('heading', { level: 1, name: 'Advanced reports' });
    await p.findByRole('heading', { level: 1 });

    // Maya protects Payment audit on the compare page; the provider overview marks it kept for her.
    await user.click(c.getByRole('button', { name: 'Compare with your current plan' }));
    await user.click(await c.findByRole('button', { name: 'Protect Payment audit' }));
    expect(await p.findByText('Kept for Maya')).toBeTruthy();
    expect(c.getByRole('button', { name: 'Protect Payment audit' }).getAttribute('aria-pressed')).toBe('true');

    // The provider publishes a Dec 18 offer with a price and its own expiry; Maya's open page shows it.
    const draft = await provider.invoke('provider.saveDraft', {
      requestId: REQ,
      decisionDay: '2026-12-18',
      providerLocks: ['AT-207'],
      validUntil: '2026-12-19T23:59:59-05:00',
      options: [{ label: 'Option A', deferredIssueKeys: ['AT-202', 'AT-204', 'AT-205', 'AT-206'], customerPrice: { currency: 'USD', minor: 0 } }],
    });
    if (!draft.ok) throw new Error(draft.error.message);
    await provider.invoke('provider.publishRevision', { requestId: REQ, revisionId: draft.data.revisionId });
    await waitFor(() => expect(c.getByText('Offer 2 for Advanced reports')).toBeTruthy());

    // Maya protects Usage insights too, so she asks for a new offer with a typed message.
    await user.click(c.getByRole('button', { name: 'Protect Usage insights' }));
    await user.click(c.getByRole('button', { name: 'Ask for a new offer' }));
    await user.type(await c.findByRole('textbox', { name: 'Note for your provider' }), 'Usage insights has to ship on Dec 23.');
    await user.click(c.getByRole('button', { name: 'Send to provider' }));
    await c.findByText('You asked for a new offer');

    // A provider page on the offer step shows her message and both protected features.
    const other = createSampleClient({ today: '2026-12-18', store: bus.connect() });
    const p2 = within(render(<ProviderApp client={other} initialScreen="offer" />).container);
    await p2.findByRole('heading', { level: 1, name: 'Maya asked for a new offer' });
    expect(p2.getByText('“Usage insights has to ship on Dec 23.”')).toBeTruthy();
    const keep = p2.getByText('Keep in the launch').parentElement!;
    expect(keep.textContent).toContain('Payment audit');
    expect(keep.textContent).toContain('Usage insights');
  });

  it('recalculates an open forecast and blocks a review from an obsolete snapshot', async () => {
    const user = userEvent.setup();
    const { provider, p, c } = sideBySide();
    await user.click(await p.findByRole('button', { name: 'Open what-if' }));
    const optionA = () => p.getByRole('button', { name: /^Option A Selected/ });
    expect(optionA().textContent).toContain('Usage insights');
    await user.click(await c.findByRole('button', { name: 'Compare with your current plan' }));
    await user.click(c.getByRole('button', { name: 'Protect Usage insights' }));
    await waitFor(() => expect(optionA().textContent).not.toContain('Usage insights'));
    expect(p.getByText('Forecast refreshed')).toBeTruthy();

    await user.click(p.getByRole('button', { name: 'Review and publish Option A' }));
    const publish = await p.findByRole<HTMLButtonElement>('button', { name: 'Publish to Maya' });
    expect(publish.disabled).toBe(false);
    await user.click(c.getByRole('button', { name: 'Protect Saved filters' }));
    await waitFor(() => expect(publish.disabled).toBe(true));
    expect(p.getByText('The forecast changed')).toBeTruthy();
    await user.click(publish);
    expect(provider.sample!.calls).not.toContain('provider.saveDraft');
  });

  it('shows stale consent on the other tab and after a reload', async () => {
    const user = userEvent.setup();
    const { bus, provider, c } = sideBySide();
    await user.click(await c.findByRole('button', { name: 'Compare with your current plan' }));
    await user.click(c.getByRole('button', { name: 'Accept this option' }));
    await user.click(await c.findByRole('checkbox'));
    await user.click(c.getByRole('button', { name: 'Accept offer' }));
    await c.findByRole('heading', { name: 'Waiting for provider confirmation' });
    provider.sample!.editEstimate('AT-207', 'backend', 16);
    await c.findByRole('heading', { name: 'This offer is out of date' });
    const reloaded = render(<ClientApp portal={createSampleClient({ today: '2026-12-18', store: bus.connect() })} />);
    await within(reloaded.container).findByRole('heading', { name: 'This offer is out of date' });
  });

  it('does not publish a saved sample draft if a new client lock conflicts', async () => {
    const { provider, portal } = sideBySide();
    const data = {
      requestId: REQ, decisionDay: '2026-12-18', providerLocks: ['AT-207'],
      validUntil: '2026-12-19T23:59:59-05:00',
      options: [{ label: 'Option A', deferredIssueKeys: ['AT-202', 'AT-204', 'AT-205', 'AT-206'], customerPrice: { currency: 'USD', minor: 0 } }],
    };
    const draft = await provider.invoke('provider.saveDraft', data);
    if (!draft.ok) throw new Error(draft.error.message);
    const first = await portal.invoke('client.getRequest', { requestId: REQ });
    if (!first.ok) throw new Error(first.error.message);
    const usageInsights = first.data.lastAgreed.milestones.find((m) => m.name === 'Usage insights')!;
    expect(await portal.sample!.setClientLock!(usageInsights.deliverableId, true)).toBe(true);
    const publish = await provider.invoke('provider.publishRevision', { requestId: REQ, revisionId: draft.data.revisionId });
    expect(publish.ok).toBe(false);
    if (!publish.ok) expect(publish.error.code).toBe('STALE_REVISION');
    const after = await portal.invoke('client.getRequest', { requestId: REQ });
    expect(after.ok && after.data.offer?.version).toBe(1);
  });

  it('shows Reset sample next to the badge only for the shared sample', async () => {
    const bus = createMemorySampleBus();
    const portal = createSampleClient({ today: '2026-12-18', store: bus.connect() });
    const shared = within(
      render(
        <SampleResetContext.Provider value={() => void portal.sample!.reset!()}>
          <ClientApp portal={portal} />
        </SampleResetContext.Provider>,
      ).container,
    );
    expect(await shared.findByRole('button', { name: 'Reset sample' })).toBeTruthy();
    const plain = within(render(<ClientApp portal={createSampleClient()} />).container);
    await plain.findByRole('heading', { level: 1 });
    expect(plain.queryByRole('button', { name: 'Reset sample' })).toBeNull();
  });
});
