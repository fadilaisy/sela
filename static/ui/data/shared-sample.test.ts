// Shared sample (SCRUM-92): two sample clients on one store behave like the provider
// and client apps side by side on one origin.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClientRequestView, ProviderRequestView } from '../../../src/shared/api.ts';
import { forecast } from '../../../src/solver/solver.ts';
import { solverInputFor } from './model.ts';
import { createSampleClient, sampleStartFor } from './sample-client.ts';
import { createBrowserSampleStore, createMemorySampleBus, pageSampleOptions, parseSampleDay, SAMPLE_STORAGE_KEY } from './shared-sample.ts';
import type { SelaClient } from './contract.ts';

const REQ = 'REQ-ATLAS-1';

async function providerView(c: SelaClient): Promise<ProviderRequestView> {
  const r = await c.invoke('provider.getWorkspace', { requestId: REQ });
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

async function clientView(c: SelaClient): Promise<ClientRequestView> {
  const r = await c.invoke('client.getRequest', { requestId: REQ });
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

/** Provider publishes the Dec 18 free option with a price and its own expiry. */
async function publishDec18(provider: SelaClient, priceMinor = 0, locks = ['AT-207'], deferred = ['AT-202', 'AT-204', 'AT-205', 'AT-206']) {
  const draft = await provider.invoke('provider.saveDraft', {
    requestId: REQ,
    decisionDay: '2026-12-18',
    providerLocks: locks,
    validUntil: '2026-12-19T23:59:59-05:00',
    options: [{ label: 'Option A', deferredIssueKeys: deferred, customerPrice: { currency: 'USD', minor: priceMinor } }],
  });
  if (!draft.ok) throw new Error(draft.error.message);
  const pub = await provider.invoke('provider.publishRevision', { requestId: REQ, revisionId: draft.data.revisionId });
  if (!pub.ok) throw new Error(pub.error.message);
  return pub.data;
}

function pair(today = '2026-12-18') {
  const bus = createMemorySampleBus();
  const provider = createSampleClient({ today, store: bus.connect() });
  const client = createSampleClient({ today, store: bus.connect() });
  return { bus, provider, client };
}

describe('shared sample store', () => {
  it('the client sees the offer the provider published, through toClientView', async () => {
    const { provider, client } = pair();
    expect((await clientView(client)).offer?.version).toBe(1);
    const rev = await publishDec18(provider, 15000);
    const cv = await clientView(client);
    expect(cv.offer?.revisionId).toBe(rev.revisionId);
    expect(cv.offer?.version).toBe(2);
    expect(cv.offer?.validUntil).toBe('2026-12-19T23:59:59-05:00');
    expect(cv.offer?.options[0].customerPrice).toEqual({ currency: 'USD', minor: 15000 });
    // The redaction still applies: no internal fields reach the client view.
    expect(JSON.stringify(cv)).not.toMatch(/AT-20\d|addedCost|rates|internalNotes/);
  });

  it("the provider sees Maya's counter message and protected features, and Maya gets the new revision", async () => {
    const { provider, client } = pair();
    const rev2 = await publishDec18(provider);
    const usage = 'D-202';
    expect(await client.sample!.setClientLock!('D-207', true)).toBe(true);
    expect((await providerView(provider)).request.clientLocks).toEqual(['D-207']);

    const offer = (await clientView(client)).offer!;
    const counter = await client.invoke('client.counter', {
      requestId: REQ,
      revisionId: offer.revisionId,
      version: offer.version,
      preferences: { addLocks: ['D-207', usage], budget: null, laterDate: null, note: 'Usage insights has to ship on Dec 23.' },
    });
    expect(counter.ok).toBe(true);

    const pv = await providerView(provider);
    expect(pv.revisions.find((r) => r.revisionId === rev2.revisionId)?.state).toBe('Countered');
    const sent = pv.consents.filter((c) => c.action === 'counter').at(-1);
    expect(sent?.counter?.note).toBe('Usage insights has to ship on Dec 23.');
    expect(sent?.counter?.addLocks).toEqual(['D-207', usage]);

    // Provider answers with a new revision that keeps Usage insights; Maya sees it.
    const rev3 = await publishDec18(provider, 20000, ['AT-207'], ['AT-201', 'AT-203', 'AT-204', 'AT-206']);
    const cv = await clientView(client);
    expect(cv.offer?.revisionId).toBe(rev3.revisionId);
    expect(cv.offer?.version).toBe(3);
    expect(cv.offer?.options[0].deferred.map((d) => d.name)).not.toContain('Usage insights');
    expect(cv.clientLocks.map((l) => l.name)).toEqual(['Payment audit']);

    // Both apps log every change to the one shared sample.
    expect(provider.sample!.operations.map((o) => o.op)).toEqual([
      'provider.saveDraft',
      'provider.publishRevision',
      'sample.protect',
      'client.counter',
      'provider.saveDraft',
      'provider.publishRevision',
    ]);
  });

  it("accepting on the client side records consent the provider sees, and no Jira write follows", async () => {
    const { provider, client } = pair();
    const rev = await publishDec18(provider);
    const r = await client.invoke('client.acceptOption', {
      requestId: REQ,
      revisionId: rev.revisionId,
      version: rev.version,
      optionId: rev.options[0].optionId,
      expectedRevisionState: 'Published',
    });
    expect(r.ok && r.data.status).toBe('Accepted');
    const pv = await providerView(provider);
    expect(pv.consents.map((c) => c.action)).toEqual(['accept']);
    expect(pv.execution).toBeNull();
    expect(provider.sample!.writes + client.sample!.writes).toBe(0);
  });

  it('notifies the other client of a change, never itself', async () => {
    const { provider, client } = pair();
    await providerView(provider);
    const onProvider = vi.fn();
    const onClient = vi.fn();
    provider.sample!.subscribe!(onProvider);
    client.sample!.subscribe!(onClient);
    await publishDec18(provider);
    expect(onClient).toHaveBeenCalledWith('change');
    expect(onProvider).not.toHaveBeenCalled();
  });

  it('reset seeds the scenario again for every client and tells the others it was a reset', async () => {
    const { provider, client } = pair();
    await publishDec18(provider);
    const onClient = vi.fn();
    client.sample!.subscribe!(onClient);
    await provider.sample!.reset!();
    expect(onClient).toHaveBeenCalledWith('reset');
    const cv = await clientView(client);
    expect(cv.offer?.version).toBe(1);
    expect(provider.sample!.operations).toEqual([]);
    expect(client.now()).toBe(sampleStartFor('2026-12-18'));
  });

  it('a new client with reset discards the stored sample; without it, joins it', async () => {
    const bus = createMemorySampleBus();
    const provider = createSampleClient({ today: '2026-12-18', store: bus.connect() });
    await publishDec18(provider);
    const joined = createSampleClient({ today: '2026-12-18', store: bus.connect() });
    expect((await clientView(joined)).offer?.version).toBe(2);
    const fresh = createSampleClient({ today: '2026-12-18', store: bus.connect(), reset: true });
    expect((await clientView(fresh)).offer?.version).toBe(1);
    expect((await clientView(joined)).offer?.version).toBe(1);
  });
});

describe('sample today', () => {
  it('?today=2026-12-18 makes the Dec 18 free forecast the current day; Dec 19 costs $200', async () => {
    const c = createSampleClient({ today: '2026-12-18' });
    expect(c.now()).toBe('2026-12-18T12:00:00-05:00');
    const view = await providerView(c);
    const f = forecast(solverInputFor(view, view.capacityPlan!.providerLocks), { budgetCap: 0, decisionDate: '2026-12-18' });
    expect(f.days[0].date).toBe('2026-12-18');
    expect(f.days[0].best?.addedCost).toBe(0);
    expect(f.days[1].date).toBe('2026-12-19');
    expect(f.days[1].best?.addedCost).toBe(200);
  });

  it('keeps the Dec 19 morning default without ?today', () => {
    expect(createSampleClient().now()).toBe('2026-12-19T09:00:00-05:00');
  });

  it('moves the shared clock forward to a later ?today, never back', async () => {
    const bus = createMemorySampleBus();
    const a = createSampleClient({ today: '2026-12-18', store: bus.connect() });
    await providerView(a);
    const b = createSampleClient({ today: '2026-12-19', store: bus.connect() });
    await providerView(b);
    await providerView(a);
    expect(a.now().slice(0, 10)).toBe('2026-12-19');
    const c = createSampleClient({ today: '2026-12-18', store: bus.connect() });
    await providerView(c);
    expect(c.now().slice(0, 10)).toBe('2026-12-19');
  });

  it('accepts only real calendar days', () => {
    expect(parseSampleDay('2026-12-18')).toBe('2026-12-18');
    expect(parseSampleDay('2026-02-30')).toBeNull();
    expect(parseSampleDay('18/12/2026')).toBeNull();
    expect(parseSampleDay(null)).toBeNull();
  });
});

describe('browser store', () => {
  afterEach(() => window.localStorage.clear());

  it('two clients on the same origin share one localStorage key and hear each other over BroadcastChannel', async () => {
    const provider = createSampleClient({ today: '2026-12-18', store: createBrowserSampleStore('atlas')! });
    const client = createSampleClient({ today: '2026-12-18', store: createBrowserSampleStore('atlas')! });
    await providerView(provider);
    const heard = new Promise<string>((resolve) => client.sample!.subscribe!(resolve));
    await publishDec18(provider);
    expect(await heard).toBe('change');
    expect(Object.keys(window.localStorage)).toEqual([SAMPLE_STORAGE_KEY]);
    expect((await clientView(client)).offer?.version).toBe(2);
  });

  it('reads ?today and ?reset=1 from the page and removes reset from the address', () => {
    window.history.replaceState(null, '', '/client/?reset=1&today=2026-12-18');
    const o = pageSampleOptions(new URLSearchParams(window.location.search), 'atlas', '2026-12-20');
    expect(o.today).toBe('2026-12-18');
    expect(o.reset).toBe(true);
    expect(o.store).toBeDefined();
    expect(window.location.search).toBe('?today=2026-12-18');
    expect(pageSampleOptions(new URLSearchParams(''), 'atlas', '2026-12-20').today).toBe('2026-12-20');
  });
});
