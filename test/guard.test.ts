// The live resolver must let Forge's consent error through, and nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NeedsAuthenticationError } from '@forge/api';
import { createEngine, PROVIDER_MODULE_TYPE } from '../src/live/engine.ts';
import { guardOperation } from '../src/live/guard.ts';
import { createStore, memoryKv } from '../src/live/store.ts';

const CTX = { accountId: 'user-b', siteId: 'site', moduleType: PROVIDER_MODULE_TYPE, projectKey: 'AT', portalRequestKey: null };
const noAppReads = new Proxy({}, { get: () => async () => assert.fail('no app read may run before the provider check') });

function firstVisit(admin: boolean) {
  const kv = memoryKv();
  let allowed = false;
  const engine = createEngine({
    store: createStore(kv),
    app: noAppReads as never,
    user: {
      getMyPermissions: async () => {
        if (!allowed) throw new NeedsAuthenticationError('Authentication Required', 'atlassian-token-service-key');
        return { status: 200, body: { permissions: { BROWSE_PROJECTS: { havePermission: true }, ADMINISTER_PROJECTS: { havePermission: admin } } } };
      },
      getIssue: async () => assert.fail('no issue read'),
      setFixVersions: async () => assert.fail('no Jira write'),
    },
  });
  const open = () => guardOperation('provider.listRequests', () => engine.handle('provider.listRequests', {}, CTX), () => {});
  return { kv, open, allow: () => { allowed = true; } };
}

test('first visit: the consent error reaches Forge and nothing is stored', async () => {
  const { kv, open } = firstVisit(true);
  await assert.rejects(open(), (e: Error) => e instanceof NeedsAuthenticationError);
  assert.equal(kv.dump().size, 0);
});

test('allowing access does not make a Browse-only member a provider', async () => {
  const { kv, open, allow } = firstVisit(false);
  await assert.rejects(open());
  allow();
  const r = await open();
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error.code, 'ACCESS_DENIED');
  assert.equal(kv.dump().size, 0);
});

test('a project admin gets in after allowing access', async () => {
  const { open, allow } = firstVisit(true);
  await assert.rejects(open());
  allow();
  assert.equal((await open()).ok, true);
});

test('any other failure stays generic and is logged without the payload', async () => {
  const logged: string[] = [];
  const r = await guardOperation('provider.getWorkspace', async () => { throw new Error('boom'); }, (m) => logged.push(m));
  assert.deepEqual(r, { ok: false, error: { code: 'VALIDATION', message: 'Sela could not complete this action. Try again.' } });
  assert.deepEqual(logged, ['sela provider.getWorkspace failed: boom']);
});
