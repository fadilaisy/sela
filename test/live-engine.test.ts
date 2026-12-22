// Live engine against an in-memory Jira and KVS. Exercises the rules the Forge
// resolver relies on: identity from context, role checks, project isolation,
// revision-bound consent, stale and expired offers, the per-request lock,
// idempotent apply, real fixVersion writes and their read-back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, type CallerContext, CLIENT_MODULE_TYPE, PROVIDER_MODULE_TYPE } from '../src/live/engine.ts';
import { createStore, memoryKv } from '../src/live/store.ts';
import { deliverableId } from '../src/live/baseline.ts';
import type { JiraAppReads, JiraResponse, JiraUserCalls } from '../src/live/jira.ts';
import { solverInputFor } from '../static/ui/data/model.ts';
import { solve } from '../src/solver/solver.ts';
import type { ProviderRequestView } from '../src/shared/api.ts';

const SOURCE = '10001';
const LATER = '10002';
const ATLAS: [string, string, number][] = [
  ['AT-1', 'Saved filters', 14],
  ['AT-2', 'Usage insights', 18],
  ['AT-3', 'Team avatars', 10],
  ['AT-4', 'Bulk import', 10],
  ['AT-5', 'Custom themes', 6],
  ['AT-6', 'Email digests', 10],
  ['AT-7', 'Payment audit', 18],
];

interface FakeIssue {
  key: string;
  summary: string;
  fixVersions: string[];
  estimateSec: number | null;
  status: 'new' | 'indeterminate' | 'done';
  reporter?: { accountId: string; displayName: string };
  links: string[];
  project: string;
}

function fakeJira(opts: { admins: string[] }) {
  const issues = new Map<string, FakeIssue>();
  for (const [key, summary, h] of ATLAS) {
    issues.set(key, { key, summary, fixVersions: [SOURCE], estimateSec: h * 3600, status: 'indeterminate', links: [], project: 'AT' });
  }
  issues.set('AT-8', { key: 'AT-8', summary: 'Advanced reports', fixVersions: [], estimateSec: 24 * 3600, status: 'new', links: ['SR-1'], project: 'AT' });
  issues.set('SR-1', { key: 'SR-1', summary: 'Advanced reports', fixVersions: [], estimateSec: null, status: 'new', reporter: { accountId: 'client-maya', displayName: 'Maya' }, links: ['AT-8'], project: 'SR' });
  issues.set('SR-2', { key: 'SR-2', summary: 'Advanced reports', fixVersions: [], estimateSec: null, status: 'new', reporter: { accountId: 'client-other', displayName: 'Other' }, links: [], project: 'SR' });
  const writes: { key: string; to: string[]; by: string }[] = [];
  let actingUser = '';
  const r = (status: number, body: unknown): JiraResponse => ({ status, body });
  const toRaw = (i: FakeIssue) => ({
    key: i.key,
    fields: {
      summary: i.summary,
      status: { statusCategory: { key: i.status } },
      fixVersions: i.fixVersions.map((id) => ({ id })),
      timeestimate: i.estimateSec,
      issuelinks: i.links.map((k) => ({ type: { name: 'Relates' }, outwardIssue: { key: k } })),
      reporter: i.reporter ?? null,
      project: { key: i.project },
    },
  });
  const app: JiraAppReads = {
    async getProject(key) {
      return key === 'AT' ? r(200, { key: 'AT', name: 'Atlas' }) : r(404, { errorMessages: ['No project'] });
    },
    async getProjectVersions() {
      return r(200, [
        { id: SOURCE, name: 'Launch Dec 23', releaseDate: '2026-12-23', released: false, archived: false },
        { id: LATER, name: 'Next', released: false, archived: false },
      ]);
    },
    async getIssue(key) {
      const i = issues.get(key);
      return i ? r(200, toRaw(i)) : r(404, { errorMessages: ['Issue does not exist'] });
    },
    async searchJql({ jql }) {
      let list = [...issues.values()].filter((i) => i.project === 'AT');
      const fv = /fixVersion = (\d+)/.exec(jql);
      if (fv) list = list.filter((i) => i.fixVersions.includes(fv[1]));
      if (/fixVersion is EMPTY/.test(jql)) list = list.filter((i) => i.fixVersions.length === 0);
      return r(200, { issues: list.map(toRaw) });
    },
  };
  const user: JiraUserCalls = {
    async getMyPermissions() {
      const admin = opts.admins.includes(actingUser);
      return r(200, { permissions: { BROWSE_PROJECTS: { havePermission: true }, ADMINISTER_PROJECTS: { havePermission: admin } } });
    },
    async getIssue(key) {
      return app.getIssue(key, []);
    },
    async setFixVersions(key, to) {
      const i = issues.get(key);
      if (!i) return r(404, null);
      i.fixVersions = [...to];
      writes.push({ key, to, by: actingUser });
      return r(204, null);
    },
  };
  return { app, user, issues, writes, as: (accountId: string) => (actingUser = accountId) };
}

const provider = (accountId = 'prov-fadil', projectKey = 'AT'): CallerContext => ({
  accountId,
  siteId: 'site',
  moduleType: PROVIDER_MODULE_TYPE,
  projectKey,
  portalRequestKey: null,
});
const client = (accountId = 'client-maya', key = 'SR-1'): CallerContext => ({
  accountId,
  siteId: 'site',
  moduleType: CLIENT_MODULE_TYPE,
  projectKey: null,
  portalRequestKey: key,
});

function setup(nowIso = '2026-12-15T15:00:00Z') {
  const jira = fakeJira({ admins: ['prov-fadil'] });
  let now = Date.parse(nowIso);
  const kv = memoryKv();
  const engine = createEngine({ store: createStore(kv), app: jira.app, user: jira.user, now: () => now });
  const callAs = async (ctx: CallerContext, op: string, payload: unknown = {}) => {
    jira.as(ctx.accountId ?? '');
    return engine.handle(op, payload, ctx);
  };
  return { jira, engine, kv, callAs, advance: (ms: number) => (now += ms) };
}

async function openRequest(s: ReturnType<typeof setup>) {
  assert.equal((await s.callAs(provider(), 'provider.listRequests')).ok, true);
  const c = await s.callAs(client(), 'client.getRequest', { requestId: 'SR-1' });
  assert.equal(c.ok, true, JSON.stringify(c));
  const w = await s.callAs(provider(), 'provider.getWorkspace', { requestId: 'SR-1' });
  assert.equal(w.ok, true, JSON.stringify(w));
  return (w as { data: ProviderRequestView }).data;
}

async function publishOffer(s: ReturnType<typeof setup>, view: ProviderRequestView, validUntil: string | null = null) {
  const day = solve(solverInputFor(view, view.capacityPlan!.providerLocks), '2026-12-18');
  const plan = day.alternatives[0];
  assert.ok(plan, 'solver found an option');
  const draft = await s.callAs(provider(), 'provider.saveDraft', {
    requestId: 'SR-1',
    decisionDay: '2026-12-18',
    providerLocks: view.capacityPlan!.providerLocks,
    validUntil,
    options: [{ label: 'Move features to Next', deferredIssueKeys: plan.deferred, customerPrice: { currency: 'USD', minor: 0 } }],
  });
  assert.equal(draft.ok, true, JSON.stringify(draft));
  const rev = (draft as { data: { revisionId: string; options: { optionId: string }[]; version: number } }).data;
  const pub = await s.callAs(provider(), 'provider.publishRevision', { requestId: 'SR-1', revisionId: rev.revisionId });
  assert.equal(pub.ok, true, JSON.stringify(pub));
  return { revisionId: rev.revisionId, optionId: rev.options[0].optionId, version: rev.version, plan };
}

test('intake builds a live baseline from Jira with the Atlas capacity reference', async () => {
  const s = setup();
  const view = await openRequest(s);
  assert.equal(view.baseline.mode, 'live');
  assert.equal(view.baseline.sourceRelease.name, 'Launch Dec 23');
  assert.equal(view.capacityPlan!.requested.issueKey, 'AT-8');
  assert.deepEqual(view.capacityPlan!.requested.hours, { backend: 16, frontend: 8 });
  assert.deepEqual(view.capacityPlan!.providerLocks, ['AT-7']);
  assert.equal(view.request.clientAccountId, 'client-maya');
  assert.equal(view.request.state, 'Submitted');
});

test('client cannot open before the provider sets Sela up, and only the reporter can open a request', async () => {
  const s = setup();
  const early = await s.callAs(client(), 'client.getRequest', { requestId: 'SR-1' });
  assert.equal(early.ok, false);
  await s.callAs(provider(), 'provider.listRequests');
  const stranger = await s.callAs(client('client-other', 'SR-1'), 'client.getRequest', { requestId: 'SR-1' });
  assert.deepEqual(stranger.ok ? null : stranger.error.code, 'ACCESS_DENIED');
  const crossKey = await s.callAs(client('client-maya', 'SR-1'), 'client.getRequest', { requestId: 'SR-2' });
  assert.deepEqual(crossKey.ok ? null : crossKey.error.code, 'ACCESS_DENIED');
});

test('role separation: client module cannot call provider ops, non-admins are not providers, other projects are isolated', async () => {
  const s = setup();
  await openRequest(s);
  const viaPortal = await s.callAs({ ...client(), moduleType: CLIENT_MODULE_TYPE }, 'provider.getWorkspace', { requestId: 'SR-1' });
  assert.equal(viaPortal.ok ? null : viaPortal.error.code, 'ACCESS_DENIED');
  const teammate = await s.callAs(provider('dev-not-admin'), 'provider.getWorkspace', { requestId: 'SR-1' });
  assert.equal(teammate.ok ? null : teammate.error.code, 'ACCESS_DENIED');
  const otherProject = await s.callAs(provider('prov-fadil', 'OTHER'), 'provider.getWorkspace', { requestId: 'SR-1' });
  assert.equal(otherProject.ok ? null : otherProject.error.code, 'ACCESS_DENIED');
  const providerAsClient = await s.callAs(client('prov-fadil'), 'client.getRequest', { requestId: 'SR-1' });
  assert.equal(providerAsClient.ok ? null : providerAsClient.error.code, 'ACCESS_DENIED');
});

test('happy path: offer, accept, confirm, apply writes Jira as the provider and verifies by read-back; apply is idempotent', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, optionId, version, plan } = await publishOffer(s, view);
  const seen = await s.callAs(client(), 'client.getRequest', { requestId: 'SR-1' });
  assert.equal(seen.ok && (seen.data as { status: string }).status, 'Offer ready');
  const blob = JSON.stringify(seen);
  assert.ok(!blob.includes('AT-'), 'client view carries no Jira issue keys');
  const acc = await s.callAs(client(), 'client.acceptOption', { requestId: 'SR-1', revisionId, optionId, version, expectedRevisionState: 'Published' });
  assert.equal(acc.ok, true, JSON.stringify(acc));
  const conf = await s.callAs(provider(), 'provider.confirmOption', { requestId: 'SR-1', revisionId, optionId, expectedRevisionState: 'Accepted' });
  assert.equal(conf.ok, true, JSON.stringify(conf));
  const apply = await s.callAs(provider(), 'provider.applyChangeSet', { requestId: 'SR-1', revisionId, optionId, operationId: 'op-1' });
  assert.equal(apply.ok, true, JSON.stringify(apply));
  assert.equal((apply as { data: { state: string } }).data.state, 'Verified');
  assert.deepEqual(s.jira.issues.get('AT-8')!.fixVersions, [SOURCE]);
  for (const k of plan.deferred) assert.deepEqual(s.jira.issues.get(k)!.fixVersions, [LATER]);
  assert.ok(s.jira.writes.every((w) => w.by === 'prov-fadil'), 'writes made as the acting provider');
  const writes = s.jira.writes.length;
  const again = await s.callAs(provider(), 'provider.applyChangeSet', { requestId: 'SR-1', revisionId, optionId, operationId: 'op-1' });
  assert.equal(again.ok, true);
  assert.equal(s.jira.writes.length, writes, 'retry with the same operation id writes nothing');
  const dup = await s.callAs(provider(), 'provider.applyChangeSet', { requestId: 'SR-1', revisionId, optionId: 'other', operationId: 'op-1' });
  assert.equal(dup.ok ? null : dup.error.code, 'DUPLICATE_OPERATION');
  const final = await s.callAs(client(), 'client.getRequest', { requestId: 'SR-1' });
  assert.equal(final.ok && (final.data as { status: string }).status, 'Verified');
  const ws = await s.callAs(provider(), 'provider.getWorkspace', { requestId: 'SR-1' });
  const audit = (ws as { data: { audit: { op: string }[] } }).data.audit.map((a) => a.op);
  for (const op of ['client.submitRequest', 'provider.publishRevision', 'client.acceptOption', 'provider.confirmOption', 'provider.applyChangeSet']) {
    assert.ok(audit.includes(op), `audit has ${op}`);
  }
});

test('client counter retires the offer and the provider sees the preferences', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, version } = await publishOffer(s, view);
  const c = await s.callAs(client(), 'client.counter', {
    requestId: 'SR-1',
    revisionId,
    version,
    preferences: { addLocks: [deliverableId('AT-1')], budget: { currency: 'EUR', minor: 5000 }, laterDate: null, note: 'Keep saved filters' },
  });
  assert.equal(c.ok, true, JSON.stringify(c));
  const ws = (await s.callAs(provider(), 'provider.getWorkspace', { requestId: 'SR-1' })) as { data: ProviderRequestView };
  const counter = ws.data.consents.find((x) => x.action === 'counter');
  assert.equal(counter?.counter?.note, 'Keep saved filters');
  assert.equal(counter?.counter?.budget?.currency, 'USD', 'currency comes from the plan, not the client');
  assert.equal(ws.data.revisions.find((r) => r.revisionId === revisionId)?.state, 'Countered');
});

test('client withdrawal closes the request and blocks later acceptance', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, optionId, version } = await publishOffer(s, view);
  const w = await s.callAs(client(), 'client.withdraw', { requestId: 'SR-1', revisionId });
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal((w as { data: { status: string } }).data.status, 'Withdrawn');
  const acc = await s.callAs(client(), 'client.acceptOption', { requestId: 'SR-1', revisionId, optionId, version, expectedRevisionState: 'Published' });
  assert.equal(acc.ok, false);
});

test('an offer past validUntil expires on read and cannot be accepted', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, optionId, version } = await publishOffer(s, view, '2026-12-15T18:00:00Z');
  s.advance(4 * 3600_000);
  const seen = (await s.callAs(client(), 'client.getRequest', { requestId: 'SR-1' })) as { data: { offer: unknown } };
  assert.equal(seen.data.offer, null, 'expired offer is not shown as open');
  const acc = await s.callAs(client(), 'client.acceptOption', { requestId: 'SR-1', revisionId, optionId, version, expectedRevisionState: 'Published' });
  assert.equal(acc.ok, false);
});

test('a material Jira change marks the open offer stale and blocks acceptance', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, optionId, version } = await publishOffer(s, view);
  s.jira.issues.get('AT-1')!.estimateSec = 30 * 3600;
  const acc = await s.callAs(client(), 'client.acceptOption', { requestId: 'SR-1', revisionId, optionId, version, expectedRevisionState: 'Published' });
  assert.equal(acc.ok, false);
  const ws = (await s.callAs(provider(), 'provider.getWorkspace', { requestId: 'SR-1' })) as { data: ProviderRequestView };
  assert.equal(ws.data.revisions.find((r) => r.revisionId === revisionId)?.state, 'Stale');
  assert.equal(ws.data.baseline.version, 2);
});

test('concurrent duplicate acceptances are serialised and recorded once', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, optionId, version } = await publishOffer(s, view);
  const input = { requestId: 'SR-1', revisionId, optionId, version, expectedRevisionState: 'Published' };
  await Promise.all([s.callAs(client(), 'client.acceptOption', input), s.callAs(client(), 'client.acceptOption', input)]);
  const ws = (await s.callAs(provider(), 'provider.getWorkspace', { requestId: 'SR-1' })) as { data: ProviderRequestView };
  assert.equal(ws.data.consents.filter((c) => c.action === 'accept').length, 1);
});

test('concurrent acceptances of two different options: exactly one wins', async () => {
  const s = setup();
  const view = await openRequest(s);
  const day = solve(solverInputFor(view, view.capacityPlan!.providerLocks), '2026-12-18');
  assert.ok(day.alternatives.length >= 2, 'solver offers at least two alternatives');
  const draft = await s.callAs(provider(), 'provider.saveDraft', {
    requestId: 'SR-1',
    decisionDay: '2026-12-18',
    providerLocks: view.capacityPlan!.providerLocks,
    validUntil: null,
    options: day.alternatives.slice(0, 2).map((p, i) => ({ label: `Option ${i}`, deferredIssueKeys: p.deferred, customerPrice: { currency: 'USD', minor: 100 * i } })),
  });
  const rev = (draft as { data: { revisionId: string; version: number; options: { optionId: string }[] } }).data;
  await s.callAs(provider(), 'provider.publishRevision', { requestId: 'SR-1', revisionId: rev.revisionId });
  const accept = (optionId: string) =>
    s.callAs(client(), 'client.acceptOption', { requestId: 'SR-1', revisionId: rev.revisionId, optionId, version: rev.version, expectedRevisionState: 'Published' });
  const results = await Promise.all(rev.options.map((o) => accept(o.optionId)));
  assert.equal(results.filter((x) => x.ok).length, 1, JSON.stringify(results.map((r) => (r.ok ? 'ok' : r.error.code))));
});

test('apply refuses to edit an issue that changed in Jira after agreement', async () => {
  const s = setup();
  const view = await openRequest(s);
  const { revisionId, optionId, version } = await publishOffer(s, view);
  await s.callAs(client(), 'client.acceptOption', { requestId: 'SR-1', revisionId, optionId, version, expectedRevisionState: 'Published' });
  await s.callAs(provider(), 'provider.confirmOption', { requestId: 'SR-1', revisionId, optionId, expectedRevisionState: 'Accepted' });
  s.jira.issues.get('AT-8')!.fixVersions = [LATER];
  const apply = await s.callAs(provider(), 'provider.applyChangeSet', { requestId: 'SR-1', revisionId, optionId, operationId: 'op-x' });
  assert.equal(apply.ok, false, 'stale consent blocks the write');
  assert.equal(s.jira.writes.length, 0);
});
