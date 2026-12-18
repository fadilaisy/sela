import { describe, expect, it } from 'vitest';
import type { ProviderRequestView } from '../../../src/shared/api.ts';
import { atlasProviderView, atlasRevision2Draft } from '../../../src/fixtures/atlas.ts';
import { forecast } from '../../../src/solver/solver.ts';
import { chooseDataMode, createBridgeClient, createSampleClient, isInsideForge } from './index.ts';
import { solverInputFor } from './model.ts';

const REQ = 'REQ-ATLAS-1';

async function workspace(client = createSampleClient()): Promise<ProviderRequestView> {
  const r = await client.invoke('provider.getWorkspace', { requestId: REQ });
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

describe('sample adapter', () => {
  it('returns the Atlas Dec 18 / Dec 19 forecast the solver tests expect (T1)', async () => {
    const view = await workspace();
    expect(view.baseline.mode).toBe('sample');
    const f = forecast(solverInputFor(view, view.capacityPlan!.providerLocks), { budgetCap: 0 });
    const cost = Object.fromEntries(f.days.map((d) => [d.date, d.best?.addedCost]));
    expect(cost['2026-12-18']).toBe(0);
    expect(cost['2026-12-19']).toBe(200);
    expect(f.lastFreeDay).toBe('2026-12-18');
    expect(f.lastAffordableDay).toBe('2026-12-18');
    expect(f.nextIncrease).toEqual({ date: '2026-12-19', addedCost: 200, shortfall: { backend: 2, frontend: 0 }, feasible: true });
    expect(f.excluded).toEqual([{ id: 'AT-207', reason: 'locked' }]);
  });

  it('prices drafts with the solver: Dec 18 matches revision 1, Dec 19 matches the revision 2 draft', async () => {
    const client = createSampleClient();
    const fixture = atlasProviderView().revisions[0].options[0];
    const dec18 = await client.invoke('provider.saveDraft', {
      requestId: REQ,
      decisionDay: '2026-12-18',
      providerLocks: ['AT-207'],
      validUntil: null,
      options: [{ label: 'Option A', deferredIssueKeys: ['AT-202', 'AT-204', 'AT-205', 'AT-206'], customerPrice: null }],
    });
    if (!dec18.ok) throw new Error(dec18.error.message);
    const a = dec18.data.options[0];
    expect(a.recoveredHours).toEqual(fixture.recoveredHours);
    expect(a.spareHoursUsed).toEqual(fixture.spareHoursUsed);
    expect(a.remainingDeficit).toEqual(fixture.remainingDeficit);
    expect(a.addedCost).toEqual(fixture.addedCost);
    expect(a.issueChanges).toEqual(fixture.issueChanges);
    expect(a.deferredDeliverableIds).toEqual(fixture.deferredDeliverableIds);

    const draft = atlasRevision2Draft().options[0];
    const dec19 = await client.invoke('provider.saveDraft', {
      requestId: REQ,
      decisionDay: '2026-12-19',
      providerLocks: ['AT-207'],
      validUntil: '2026-12-20T23:59:59-05:00',
      options: [{ label: 'Option A', deferredIssueKeys: ['AT-201', 'AT-202', 'AT-203', 'AT-204', 'AT-206'], customerPrice: null }],
    });
    if (!dec19.ok) throw new Error(dec19.error.message);
    const b = dec19.data.options[0];
    expect(dec19.data.revisionId).toBe('REV-ATLAS-2');
    expect(dec19.data.version).toBe(2);
    expect(dec19.data.decisionDay).toBe('2026-12-19');
    expect(dec19.data.validUntil).toBe('2026-12-20T23:59:59-05:00');
    expect(b.recoveredHours).toEqual(draft.recoveredHours);
    expect(b.spareHoursUsed).toEqual(draft.spareHoursUsed);
    expect(b.remainingDeficit).toEqual(draft.remainingDeficit);
    expect(b.addedCost).toEqual({ currency: 'USD', minor: 20000 });
    expect(b.addedCost).toEqual(draft.addedCost);
    expect(b.issueChanges).toEqual(draft.issueChanges);
    expect(b.customerPrice).toBeNull();
  });

  it('refuses a draft the solver does not offer on that day', async () => {
    const r = await createSampleClient().invoke('provider.saveDraft', {
      requestId: REQ,
      decisionDay: '2026-12-19',
      providerLocks: ['AT-207'],
      validUntil: null,
      options: [{ label: 'Option A', deferredIssueKeys: ['AT-202'], customerPrice: null }],
    });
    expect(r.ok).toBe(false);
  });

  it('runs publish, accept, confirm and apply on a private sample copy', async () => {
    const client = createSampleClient();
    const draft = await client.invoke('provider.saveDraft', {
      requestId: REQ,
      decisionDay: '2026-12-19',
      providerLocks: ['AT-207'],
      validUntil: '2026-12-20T23:59:59-05:00',
      options: [{ label: 'Option A', deferredIssueKeys: ['AT-201', 'AT-202', 'AT-203', 'AT-204', 'AT-206'], customerPrice: { currency: 'USD', minor: 20000 } }],
    });
    if (!draft.ok) throw new Error(draft.error.message);
    const ids = { requestId: REQ, revisionId: draft.data.revisionId, optionId: draft.data.options[0].optionId };
    expect((await client.invoke('provider.publishRevision', { requestId: REQ, revisionId: ids.revisionId })).ok).toBe(true);
    let view = await workspace(client);
    expect(view.request.currentRevisionId).toBe('REV-ATLAS-2');
    expect(view.revisions[0]).toMatchObject({ state: 'Withdrawn', supersededBy: 'REV-ATLAS-2' });

    const accepted = await client.invoke('client.acceptOption', { ...ids, expectedRevisionState: 'Published' });
    expect(accepted.ok && accepted.data.status).toBe('Accepted');
    expect((await client.invoke('provider.confirmStaffing', ids)).ok).toBe(true);
    const confirmed = await client.invoke('provider.confirmOption', { ...ids, expectedRevisionState: 'Accepted' });
    expect(confirmed.ok).toBe(true);
    const ex = await client.invoke('provider.applyChangeSet', { ...ids, operationId: 'OP-1' });
    if (!ex.ok) throw new Error(ex.error.message);
    expect(ex.data.state).toBe('Verified');
    expect(ex.data.mode).toBe('sample');
    view = await workspace(client);
    expect(view.request.state).toBe('Resolved');
    expect(view.baseline.issues.find((i) => i.issueKey === 'AT-201')!.fixVersionIds).toEqual(['10002']);
    // A fresh sample is untouched.
    expect((await workspace()).baseline.issues.find((i) => i.issueKey === 'AT-201')!.fixVersionIds).toEqual(['10001']);
  });

  it('marks the accepted offer stale when an estimate changes in Jira', async () => {
    const client = createSampleClient();
    const view = await workspace(client);
    const rev = view.revisions[0];
    const ids = { requestId: REQ, revisionId: rev.revisionId, optionId: rev.options[0].optionId };
    expect((await client.invoke('client.acceptOption', { ...ids, expectedRevisionState: 'Published' })).ok).toBe(true);
    client.sample!.editEstimate('AT-207', 'backend', 16);
    const after = await workspace(client);
    expect(after.revisions[0].state).toBe('Stale');
    const r = await client.invoke('provider.confirmOption', { ...ids, expectedRevisionState: 'Accepted' });
    expect(r.ok).toBe(false);
  });

  it('denies unknown requests and the denied scenario', async () => {
    expect((await createSampleClient().invoke('provider.getWorkspace', { requestId: 'REQ-OTHER' })).ok).toBe(false);
    const r = await createSampleClient({ scenario: 'denied' }).invoke('provider.getWorkspace', { requestId: REQ });
    expect(!r.ok && r.error.code).toBe('ACCESS_DENIED');
    expect(createSampleClient({ scenario: 'empty' }).defaultRequestId).toBeNull();
  });
});

describe('data mode', () => {
  it('uses sample outside Forge or when VITE_SELA_DATA=sample', () => {
    expect(chooseDataMode(undefined, false)).toBe('sample');
    expect(chooseDataMode('live', false)).toBe('sample');
    expect(chooseDataMode('sample', true)).toBe('sample');
    expect(chooseDataMode(undefined, true)).toBe('live');
    expect(isInsideForge({})).toBe(false);
    expect(isInsideForge({ __bridge: {} })).toBe(true);
  });

  it('bridge client forwards the operation name and payload', async () => {
    const calls: unknown[] = [];
    const client = createBridgeClient({
      requestId: REQ,
      invoke: async (key, payload) => {
        calls.push([key, payload]);
        return { ok: false, error: { code: 'ACCESS_DENIED', message: 'no' } };
      },
    });
    const r = await client.invoke('provider.getWorkspace', { requestId: REQ });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([['provider.getWorkspace', { requestId: REQ }]]);
    const bad = createBridgeClient({ requestId: REQ, invoke: async () => 'nope' });
    await expect(bad.invoke('provider.getWorkspace', { requestId: REQ })).rejects.toThrow();
  });
});
