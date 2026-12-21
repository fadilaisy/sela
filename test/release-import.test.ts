import { handleForecastRelease } from '../src/release/forecast.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importLiveRelease, listLiveReleases, MAX_PAGES } from '../src/release/live.ts';
import { releaseSourceFor } from '../src/release/source.ts';
import { sampleReleaseImport } from '../src/release/sample.ts';
import { toIssueSnapshots } from '../src/release/boundary.ts';
import { handleImportRelease, handleListReleases, type ForgeContext } from '../src/release/handlers.ts';
import { isProvider } from '../src/access/provider.ts';
import type { JiraReadPort, JiraResponse, LiveContext, SearchJqlBody } from '../src/release/types.ts';

const CTX: LiveContext = {
  siteId: 'site-1',
  projectKey: 'SL',
  accountId: 'user-1',
  now: () => '2026-12-18T10:00:00.000Z',
};
const SP = 'customfield_10016';

const ok = (body: unknown): JiraResponse => ({ status: 200, body });
const err = (status: number): JiraResponse => ({ status, body: { errorMessages: ['nope'] } });

const PERMS_OK = ok({
  permissions: {
    BROWSE_PROJECTS: { havePermission: true },
    EDIT_ISSUES: { havePermission: true },
    SCHEDULE_ISSUES: { havePermission: false },
    ADMINISTER_PROJECTS: { havePermission: true },
  },
});

function issue(key: string, fields: Record<string, unknown> = {}) {
  return {
    id: `1${key.split('-')[1]}`,
    key,
    fields: {
      summary: `Summary ${key}`,
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { accountId: `acc-${key}`, displayName: `Dev ${key}` },
      fixVersions: [{ id: '10100' }],
      issuelinks: [],
      timeoriginalestimate: 7200,
      timeestimate: 3600,
      [SP]: 3,
      ...fields,
    },
  };
}

interface Script {
  project?: JiraResponse;
  perms?: JiraResponse | JiraResponse[];
  version?: JiraResponse;
  versions?: JiraResponse;
  fields?: JiraResponse;
  pages?: JiraResponse[];
}

/** Scripted read-only Jira. Records every call. */
function fakeJira(script: Script) {
  const calls: string[] = [];
  const searches: SearchJqlBody[] = [];
  const perms = Array.isArray(script.perms) ? [...script.perms] : null;
  let page = 0;
  const port: JiraReadPort = {
    async getProject(k) {
      calls.push(`project ${k}`);
      return script.project ?? ok({ id: '10000', key: k, name: 'Sela Test' });
    },
    async getMyPermissions(k) {
      calls.push(`perms ${k}`);
      if (perms) return perms.shift() ?? PERMS_OK;
      return (script.perms as JiraResponse | undefined) ?? PERMS_OK;
    },
    async getVersion(id) {
      calls.push(`version ${id}`);
      return script.version ?? ok({ id, name: 'Launch', projectId: 10000, releaseDate: '2026-12-23', released: false, archived: false });
    },
    async getProjectVersions(k) {
      calls.push(`versions ${k}`);
      return script.versions ?? ok([{ id: '10100', name: 'Launch', released: false, archived: false }]);
    },
    async getFields() {
      calls.push('fields');
      return script.fields ?? ok([{ id: 'summary', name: 'Summary' }, { id: SP, name: 'Story point estimate', schema: { custom: 'com.pyxis.greenhopper.jira:jsw-story-points' } }]);
    },
    async searchJql(body) {
      calls.push(`search ${body.nextPageToken ?? 'first'}`);
      searches.push(structuredClone(body));
      return script.pages?.[page++] ?? ok({ issues: [], isLast: true });
    },
  };
  return { port, calls, searches };
}

test('reads every page with nextPageToken (3 pages)', async () => {
  const jira = fakeJira({
    pages: [
      ok({ issues: [issue('SL-1'), issue('SL-2')], nextPageToken: 'p2', isLast: false }),
      ok({ issues: [issue('SL-3')], nextPageToken: 'p3', isLast: false }),
      ok({ issues: [issue('SL-4')], isLast: true }),
    ],
  });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  assert.deepEqual(res.data.issues.map((i) => i.issueKey), ['SL-1', 'SL-2', 'SL-3', 'SL-4']);
  assert.equal(res.data.coverage.pagesRead, 3);
  assert.deepEqual(jira.searches.map((s) => s.nextPageToken), [undefined, 'p2', 'p3']);
  assert.equal(jira.searches[0].jql, 'project = 10000 AND fixVersion = 10100 ORDER BY key ASC');
  assert.ok(jira.searches[0].fields.includes(SP), 'story points field requested by its site id');
  assert.ok(jira.searches[0].fields.includes('issuelinks'));
  // Access is checked before any search.
  assert.deepEqual(jira.calls.slice(0, 3), ['project SL', 'perms SL', 'version 10100']);
  const first = res.data.issues[0];
  assert.deepEqual(first.assignee, { accountId: 'acc-SL-1', displayName: 'Dev SL-1' });
  assert.deepEqual(first.status, { name: 'In Progress', category: 'in_progress' });
  assert.equal(res.data.mode, 'live');
  assert.equal(res.data.actor.permissions.BROWSE_PROJECTS, true);
  assert.equal(res.data.actor.permissions.SCHEDULE_ISSUES, false);
});

test('a page without isLast but with no token ends the read; a repeated token fails', async () => {
  const done = await importLiveRelease(fakeJira({ pages: [ok({ issues: [issue('SL-1')] })] }).port, CTX, '10100');
  assert.equal(done.state, 'imported');
  const loop = await importLiveRelease(
    fakeJira({
      pages: [
        ok({ issues: [issue('SL-1')], nextPageToken: 'same', isLast: false }),
        ok({ issues: [issue('SL-2')], nextPageToken: 'same', isLast: false }),
      ],
    }).port,
    CTX,
    '10100',
  );
  assert.equal(loop.state, 'failed');
  assert.ok(MAX_PAGES >= 10);
});

test('an explicitly incomplete page cannot report a successful release import', async () => {
  const jira = fakeJira({ pages: [ok({ issues: [issue('SL-1')], isLast: false })] });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'failed');
});

test('malformed and repeated rows cannot silently produce a misleading import', async () => {
  for (const rows of [[issue('SL-1'), { key: 'SL-2' }], [issue('SL-1'), issue('SL-1')]]) {
    const jira = fakeJira({ pages: [ok({ issues: rows, isLast: true })] });
    assert.equal((await importLiveRelease(jira.port, CTX, '10100')).state, 'failed');
  }
});

test('a version response must match the selected release before searching', async () => {
  const jira = fakeJira({ version: ok({ id: '10101', name: 'Next', projectId: 10000 }) });
  assert.equal((await importLiveRelease(jira.port, CTX, '10100')).state, 'failed');
  assert.equal(jira.searches.length, 0);
});

test('missing estimates stay unknown (null + flag); a real 0 stays 0', async () => {
  const jira = fakeJira({
    pages: [
      ok({
        issues: [
          issue('SL-1', { timeoriginalestimate: null, timeestimate: undefined, [SP]: null }),
          issue('SL-2', { timeoriginalestimate: 0, timeestimate: 0, [SP]: 0 }),
          issue('SL-3'),
        ],
        isLast: true,
      }),
    ],
  });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  const [missing, zero, known] = res.data.issues;
  assert.deepEqual(missing.estimate, {
    originalHours: null,
    remainingHours: null,
    storyPoints: null,
    unknown: ['originalHours', 'remainingHours', 'storyPoints'],
  });
  assert.deepEqual(zero.estimate, { originalHours: 0, remainingHours: 0, storyPoints: 0, unknown: [] });
  assert.deepEqual(known.estimate, { originalHours: 2, remainingHours: 1, storyPoints: 3, unknown: [] });
  assert.equal(res.data.coverage.unknownEstimateCount, 1);
});

test('no story points field on the site: story points unknown, import still works', async () => {
  const jira = fakeJira({ fields: ok([{ id: 'summary', name: 'Summary' }]), pages: [ok({ issues: [issue('SL-1')], isLast: true })] });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  assert.deepEqual(res.data.storyPointsFieldIds, []);
  assert.equal(res.data.issues[0].estimate.storyPoints, null);
  assert.deepEqual(res.data.issues[0].estimate.unknown, ['storyPoints']);
});

test('both story points fields: the first numeric value wins, either field', async () => {
  const CO = 'customfield_10026';
  const jira = fakeJira({
    fields: ok([
      { id: CO, name: 'Story Points', schema: { custom: 'com.pyxis.greenhopper.jira:jsw-story-points' } },
      { id: SP, name: 'Story point estimate', schema: { custom: 'com.pyxis.greenhopper.jira:jsw-story-points' } },
    ]),
    pages: [ok({ issues: [issue('SL-1', { [SP]: null, [CO]: 8 }), issue('SL-2', { [CO]: null })], isLast: true })],
  });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  assert.deepEqual(res.data.storyPointsFieldIds, [CO, SP]);
  assert.ok(jira.searches[0].fields.includes(CO) && jira.searches[0].fields.includes(SP));
  assert.deepEqual(res.data.issues.map((i) => i.estimate.storyPoints), [8, 3]);
});

test('403 and 404 on the project are an explicit denial, and nothing is searched', async () => {
  for (const status of [403, 404]) {
    const jira = fakeJira({ project: err(status) });
    const res = await importLiveRelease(jira.port, CTX, '10100');
    assert.deepEqual(res, { state: 'denied', reason: 'project_not_visible', httpStatus: status, message: 'Jira hides project SL from you' });
    assert.ok(!jira.calls.some((c) => c.startsWith('search')));
    const list = await listLiveReleases(fakeJira({ project: err(status) }).port, CTX);
    assert.equal(list.state, 'denied');
  }
});

test('401 is denied as unauthenticated', async () => {
  const res = await importLiveRelease(fakeJira({ project: err(401) }).port, CTX, '10100');
  assert.equal(res.state, 'denied');
  if (res.state === 'denied') assert.equal(res.reason, 'unauthenticated');
});

test('no Browse Projects (or not reported) is denied before any release read', async () => {
  const no = ok({ permissions: { BROWSE_PROJECTS: { havePermission: false } } });
  const unreported = ok({ permissions: {} });
  for (const perms of [no, unreported]) {
    const jira = fakeJira({ perms });
    const res = await importLiveRelease(jira.port, CTX, '10100');
    assert.equal(res.state, 'denied');
    if (res.state === 'denied') assert.equal(res.reason, 'no_browse_permission');
    assert.deepEqual(jira.calls, ['project SL', 'perms SL']);
  }
});

test('release hidden (404) or in another project is denied', async () => {
  const hidden = await importLiveRelease(fakeJira({ version: err(404) }).port, CTX, '10100');
  assert.equal(hidden.state, 'denied');
  if (hidden.state === 'denied') assert.equal(hidden.reason, 'release_not_visible');
  const other = await importLiveRelease(
    fakeJira({ version: ok({ id: '20000', name: 'Other', projectId: 99999 }) }).port,
    CTX,
    '20000',
  );
  assert.equal(other.state, 'denied');
  if (other.state === 'denied') assert.equal(other.reason, 'release_not_in_project');
});

test('search 400: denied when a re-check denies, failed when access still holds', async () => {
  const revoked = fakeJira({
    perms: [PERMS_OK, ok({ permissions: { BROWSE_PROJECTS: { havePermission: false } } })],
    pages: [err(400)],
  });
  const res = await importLiveRelease(revoked.port, CTX, '10100');
  assert.equal(res.state, 'denied');
  if (res.state === 'denied') assert.equal(res.reason, 'no_browse_permission');

  const stillOk = await importLiveRelease(fakeJira({ pages: [err(400)] }).port, CTX, '10100');
  assert.deepEqual(stillOk, { state: 'failed', httpStatus: 400, message: 'Jira rejected the release search' });
});

test('access revoked between pages (search 403) is denied, never a partial success', async () => {
  const jira = fakeJira({ pages: [ok({ issues: [issue('SL-1')], nextPageToken: 'p2', isLast: false }), err(403)] });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'denied');
});

test('5xx and 429 are failures, not denials', async () => {
  for (const status of [500, 503, 429]) {
    const res = await importLiveRelease(fakeJira({ pages: [err(status)] }).port, CTX, '10100');
    assert.equal(res.state, 'failed', `status ${status}`);
  }
  const p = await importLiveRelease(fakeJira({ project: err(500) }).port, CTX, '10100');
  assert.equal(p.state, 'failed');
});

test('an empty release is a success only after the access check passed', async () => {
  const jira = fakeJira({ pages: [ok({ issues: [], isLast: true })] });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'imported');
  if (res.state === 'imported') assert.equal(res.data.issues.length, 0);
  assert.deepEqual(jira.calls.slice(0, 2), ['project SL', 'perms SL']);
});

test('non-numeric release id is rejected before any Jira call (JQL injection)', async () => {
  const jira = fakeJira({});
  const res = await importLiveRelease(jira.port, CTX, '10100 OR project = X');
  assert.equal(res.state, 'failed');
  assert.deepEqual(jira.calls, []);
});

test('links: inward Blocks is a dependency, outward is not, outside links are unknown', async () => {
  const blocks = { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' };
  const jira = fakeJira({
    pages: [
      ok({
        issues: [
          // SL-2 is blocked by SL-1 (in release) and by OUT-9 (outside); SL-2 blocks SL-3.
          issue('SL-2', {
            issuelinks: [
              { type: blocks, inwardIssue: { key: 'SL-1' } },
              { type: blocks, inwardIssue: { key: 'OUT-9' } },
              { type: blocks, outwardIssue: { key: 'SL-3' } },
            ],
          }),
          issue('SL-1'),
          issue('SL-3', { issuelinks: undefined }),
        ],
        isLast: true,
      }),
    ],
  });
  const res = await importLiveRelease(jira.port, CTX, '10100');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  const sl2 = res.data.issues.find((i) => i.issueKey === 'SL-2')!;
  assert.deepEqual(sl2.dependsOn, ['SL-1', 'OUT-9']);
  assert.deepEqual(
    sl2.links.map((l) => [l.issueKey, l.direction, l.relation, l.access]),
    [
      ['SL-1', 'inward', 'is blocked by', 'readable'],
      ['OUT-9', 'inward', 'is blocked by', 'unknown'],
      ['SL-3', 'outward', 'blocks', 'readable'],
    ],
  );
  const sl3 = res.data.issues.find((i) => i.issueKey === 'SL-3')!;
  assert.equal(sl3.linksKnown, false);
  assert.equal(res.data.coverage.unknownLinkCount, 1);
  assert.equal(res.data.coverage.linksUnknownIssueCount, 1);
  const snapshots = toIssueSnapshots(res.data);
  assert.deepEqual(snapshots.find((s) => s.issueKey === 'SL-2'), {
    issueKey: 'SL-2',
    summary: 'Summary SL-2',
    statusCategory: 'in_progress',
    fixVersionIds: ['10100'],
    dependsOn: ['SL-1', 'OUT-9'],
    access: 'readable',
  });
  assert.equal(snapshots.find((s) => s.issueKey === 'SL-3')?.access, 'unknown');
});

test('sample mode never touches the Jira port', async () => {
  let portBuilt = 0;
  const live = fakeJira({});
  const source = releaseSourceFor('sample', CTX, () => {
    portBuilt++;
    return live.port;
  });
  const list = await source.listReleases();
  const res = await source.importRelease('10001');
  assert.equal(portBuilt, 0, 'live port factory was called in sample mode');
  assert.deepEqual(live.calls, []);
  assert.equal(list.state, 'listed');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  assert.equal(res.data.mode, 'sample');
  // Atlas fixture: AT-201 Saved filters has 10 backend + 4 frontend remaining.
  const at201 = res.data.issues.find((i) => i.issueKey === 'AT-201')!;
  assert.equal(at201.estimate.remainingHours, 14);
  assert.equal(at201.estimate.originalHours, null);
  assert.ok(at201.estimate.unknown.includes('originalHours'));
  assert.ok(!res.data.issues.some((i) => i.issueKey === 'AT-208'), 'requested issue is not in the release yet');
});

test('sample data stays out of live mode, and the live source uses only Jira data', async () => {
  const live = fakeJira({ pages: [ok({ issues: [issue('SL-1')], isLast: true })] });
  const source = releaseSourceFor('live', CTX, () => live.port);
  const res = await source.importRelease('10100');
  assert.equal(res.state, 'imported');
  if (res.state !== 'imported') return;
  const json = JSON.stringify(res.data);
  assert.equal(res.data.mode, 'live');
  for (const leak of ['sample', 'AT-20', 'Atlas']) assert.ok(!json.includes(leak), `live payload contains ${leak}`);
  // And the sample payload is fresh each call, so editing one cannot change the next.
  const a = sampleReleaseImport();
  a.issues[0].summary = 'edited';
  assert.notEqual(sampleReleaseImport().issues[0].summary, 'edited');
});

// ---- N1: provider role on the server (PR #11 review) ----

const BROWSE_ONLY = ok({
  permissions: {
    BROWSE_PROJECTS: { havePermission: true },
    EDIT_ISSUES: { havePermission: true },
    SCHEDULE_ISSUES: { havePermission: true },
    ADMINISTER_PROJECTS: { havePermission: false },
  },
});

test('Browse Projects without the provider role is denied before any release data', async () => {
  for (const run of [
    (port: JiraReadPort) => importLiveRelease(port, CTX, '10100'),
    (port: JiraReadPort) => listLiveReleases(port, CTX),
  ]) {
    const jira = fakeJira({ perms: BROWSE_ONLY });
    const res = await run(jira.port);
    assert.equal(res.state, 'denied');
    if (res.state === 'denied') assert.equal(res.reason, 'not_provider');
    assert.deepEqual(jira.calls, ['project SL', 'perms SL'], 'no version, versions, field or search call');
  }
  const unreported = fakeJira({ perms: ok({ permissions: { BROWSE_PROJECTS: { havePermission: true } } }) });
  const res = await importLiveRelease(unreported.port, CTX, '10100');
  assert.equal(res.state === 'denied' && res.reason, 'not_provider');
});

test('provider rule fails closed', () => {
  assert.equal(isProvider({ BROWSE_PROJECTS: true, ADMINISTER_PROJECTS: true }), true);
  assert.equal(isProvider({ BROWSE_PROJECTS: true, ADMINISTER_PROJECTS: false }), false);
  assert.equal(isProvider({ BROWSE_PROJECTS: true, ADMINISTER_PROJECTS: null }), false);
  assert.equal(isProvider({ BROWSE_PROJECTS: false, ADMINISTER_PROJECTS: true }), false);
});

const PAGE_CTX: ForgeContext = { accountId: 'runtime-user', cloudId: 'site-1', extension: { type: 'jira:projectPage', project: { key: 'SL' } } };

test('a call from the portal module is denied in both modes without building the Jira port', async () => {
  const portal: ForgeContext[] = [
    { ...PAGE_CTX, extension: { type: 'jiraServiceManagement:portalRequestDetail', project: { key: 'SL' } } },
    { ...PAGE_CTX, moduleKey: 'sela-client-request' },
    // The separate import page was folded into sela-provider-page; its old key is no longer accepted.
    { ...PAGE_CTX, moduleKey: 'sela-release-import' },
    { ...PAGE_CTX, extension: { type: 'jira:issuePanel', project: { key: 'SL' } } },
  ];
  for (const ctx of portal) {
    for (const mode of ['live', 'sample']) {
      let built = 0;
      const deps = { livePort: () => { built++; return fakeJira({}).port; } };
      const list = await handleListReleases({ mode }, ctx, deps);
      const imp = await handleImportRelease({ mode, versionId: '10001' }, ctx, deps);
      assert.equal(list.state === 'denied' && list.reason, 'wrong_module');
      assert.equal(imp.state === 'denied' && imp.reason, 'wrong_module');
      assert.equal(built, 0);
    }
  }
});

test('project page calls pass the module check with or without a module key', async () => {
  for (const ctx of [PAGE_CTX, { ...PAGE_CTX, moduleKey: 'sela-provider-page' }, { accountId: 'runtime-user', extension: { project: { key: 'SL' } } }]) {
    const res = await handleImportRelease({ mode: 'sample', versionId: '10001' }, ctx, { livePort: () => fakeJira({}).port });
    assert.equal(res.state, 'imported');
  }
  const denied = await handleListReleases({ mode: 'sample' }, { ...PAGE_CTX, extension: { type: 'jiraServiceManagement:portalRequestDetail' } }, { livePort: () => fakeJira({}).port });
  assert.ok(denied.state === 'denied' && denied.message.includes('jiraServiceManagement:portalRequestDetail'), 'received module shown for diagnosis');
});

test('role, account and project sent in the payload are ignored', async () => {
  const jira = fakeJira({ perms: BROWSE_ONLY });
  const res = await handleImportRelease(
    { mode: 'live', versionId: '10100', role: 'provider', accountId: 'admin-1', projectKey: 'OTHER', isProvider: true },
    PAGE_CTX,
    { livePort: () => jira.port },
  );
  assert.equal(res.state === 'denied' && res.reason, 'not_provider');
  assert.deepEqual(jira.calls, ['project SL', 'perms SL'], 'project comes from the page context');

  const allowed = fakeJira({ pages: [ok({ issues: [issue('SL-1')], isLast: true })] });
  const ok2 = await handleImportRelease({ mode: 'live', versionId: '10100', accountId: 'spoofed' }, PAGE_CTX, {
    livePort: () => allowed.port,
    now: () => '2026-12-18T12:00:00.000Z',
  });
  assert.equal(ok2.state, 'imported');
  if (ok2.state === 'imported') assert.deepEqual([ok2.data.actor.accountId, ok2.data.actor.role], ['runtime-user', 'provider']);
});

// Judge flow: authorized Jira import is the source of the options, not Atlas/browser state.
test('release forecast prices a Jira snapshot with the same options solver', async () => {
  const context: ForgeContext = { accountId: 'user-1', moduleKey: 'sela-provider-page', extension: { type: 'jira:projectPage', project: { key: 'SL' } } };
  const payload = { mode: 'live', versionId: '10100', requestedHours: 6, spareHours: 2, extraHours: 4, hourlyRate: 100 };
  const check = async (remainingSeconds: number) => {
    const jira = fakeJira({ pages: [ok({ issues: [
      issue('SL-1', { timeestimate: remainingSeconds }),
      issue('SL-2', { timeestimate: null }),
    ], isLast: true })] });
    const result = await handleForecastRelease(payload, context, { livePort: () => jira.port, now: CTX.now });
    assert.equal(result.state, 'forecast');
    assert.ok(jira.calls.includes('search first'));
    assert.equal(result.mode, 'live');
    assert.equal(result.notConsidered, 1);
    assert.ok(result.options.every((option) => !option.deferred.includes('SL-2')));
    return result.options.map((option) => [option.deferred, option.addedCost]);
  };
  assert.deepEqual(await check(14400), [[['SL-1'], 0], [[], 400]]);
  assert.deepEqual(await check(7200), [[['SL-1'], 200], [[], 400]]);
});

test('release forecast never reads release data for a browse-only actor', async () => {
  const context: ForgeContext = { accountId: 'user-2', moduleKey: 'sela-provider-page', extension: { type: 'jira:projectPage', project: { key: 'SL' } } };
  const jira = fakeJira({ perms: ok({ permissions: {
    BROWSE_PROJECTS: { havePermission: true }, ADMINISTER_PROJECTS: { havePermission: false },
  } }) });
  const result = await handleForecastRelease({ mode: 'live', versionId: '10100', requestedHours: 6,
    spareHours: 2, extraHours: 4, hourlyRate: 100 }, context, { livePort: () => jira.port });
  assert.equal(result.state, 'denied');
  if (result.state === 'denied') assert.equal(result.reason, 'not_provider');
  assert.deepEqual(jira.calls, ['project SL', 'perms SL']);
});
