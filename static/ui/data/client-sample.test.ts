// Client-portal scenarios of the sample adapter (SCRUM-85).
import { describe, expect, it } from 'vitest';
import type { ClientRequestView } from '../../../src/shared/api.ts';
import { atlasClientView } from '../../../src/fixtures/atlas-client.ts';
import type { SampleScenario } from './contract.ts';
import { createSampleClient } from './sample-client.ts';

const REQ = 'REQ-ATLAS-1';

async function clientView(scenario: SampleScenario): Promise<ClientRequestView> {
  const r = await createSampleClient({ scenario }).invoke('client.getRequest', { requestId: REQ });
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

describe('sample adapter, client scenarios', () => {
  it('serves the Atlas client fixture by default', async () => {
    expect(await clientView('atlas')).toEqual(atlasClientView);
  });

  it('has no offer while the provider is estimating', async () => {
    const v = await clientView('waiting');
    expect(v.status).toBe('Awaiting estimate');
    expect(v.offer).toBeNull();
  });

  it('publishes a Dec 19 offer with two priced options and an expiry', async () => {
    const v = await clientView('two-options');
    expect(v.offer?.version).toBe(2);
    expect(v.offer?.options).toHaveLength(2);
    expect(v.offer?.validUntil).toBe('2026-12-20T23:59:59-05:00');
    expect(v.offer?.options.map((o) => o.customerPrice.minor)).toEqual([20000, 45000]);
  });

  it('walks accepted -> pending resolution -> verified', async () => {
    expect((await clientView('accepted')).status).toBe('Accepted');
    const confirmed = await clientView('confirmed');
    expect(confirmed.status).toBe('Pending resolution');
    expect(confirmed.offer?.state).toBe('Confirmed');
    expect((await clientView('verified')).status).toBe('Verified');
  });

  it('refuses acceptance of an expired offer on the server too', async () => {
    const client = createSampleClient({ scenario: 'expired' });
    const r = await client.invoke('client.acceptOption', {
      requestId: REQ,
      revisionId: 'REV-ATLAS-1',
      optionId: 'OPT-ATLAS-1-A',
      expectedRevisionState: 'Published',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('STALE_REVISION');
  });

  it('marks the offer stale right after the first read in the stale scenario', async () => {
    const client = createSampleClient({ scenario: 'stale' });
    const first = await client.invoke('client.getRequest', { requestId: REQ });
    expect(first.ok && first.data.offer?.state).toBe('Published');
    const r = await client.invoke('client.acceptOption', {
      requestId: REQ,
      revisionId: 'REV-ATLAS-1',
      optionId: 'OPT-ATLAS-1-A',
      expectedRevisionState: 'Published',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('STALE_REVISION');
  });

  it('turns withdrawal after acceptance into a cancellation request for review (D5)', async () => {
    const client = createSampleClient({ scenario: 'accepted' });
    const w = await client.invoke('client.withdraw', { requestId: REQ, revisionId: 'REV-ATLAS-1' });
    expect(w.ok).toBe(false);
    const c = await client.invoke('client.requestCancellation', {
      requestId: REQ,
      revisionId: 'REV-ATLAS-1',
      optionId: 'OPT-ATLAS-1-A',
      reason: 'Budget was cut',
    });
    expect(c.ok && c.data.status).toBe('PendingReview');
  });

  it('records operations and makes no sample Jira write on client acceptance', async () => {
    const client = createSampleClient();
    await client.invoke('client.acceptOption', {
      requestId: REQ,
      revisionId: 'REV-ATLAS-1',
      optionId: 'OPT-ATLAS-1-A',
      expectedRevisionState: 'Published',
    });
    expect(client.sample!.calls).toEqual(['client.acceptOption']);
    expect(client.sample!.writes).toBe(0);
  });
});
