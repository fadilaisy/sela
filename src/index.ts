// Forge resolver entry point (manifest.yml function "resolver").
// SCRUM-91 wires the release import. Every Jira call uses api.asUser(), never
// asApp(), so Jira enforces the acting user's own permissions (PRD §05, N1).
// Request handling and the N1 checks (calling module, server account and
// project, provider role) live in src/release/handlers.ts and src/access.
// Operations not defined here are not available yet (other workstreams).
import ResolverImport from '@forge/resolver';
import { asApp, asUser, route, type Route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { handleImportRelease, handleListReleases, type ForgeContext } from './release/handlers.ts';
import type { JiraReadPort, JiraResponse } from './release/types.ts';
import { createEngine, type CallerContext } from './live/engine.ts';
import type { JiraAppReads, JiraUserCalls } from './live/jira.ts';
import { createStore, type KvPort } from './live/store.ts';

// @forge/resolver is CommonJS with a default export. Bundlers differ on whether
// the default import is the class or the module object, so accept both.
type ResolverCtor = typeof ResolverImport.default;
const Resolver: ResolverCtor =
  (ResolverImport as unknown as { default?: ResolverCtor }).default ?? (ResolverImport as unknown as ResolverCtor);

/**
 * Live read port over asUser(). Read-only: GET, plus the POST that runs a JQL
 * search. A NeedsAuthenticationError (user has not allowed access yet) is not
 * caught, so Forge can show its consent prompt.
 */
function asUserPort(): JiraReadPort {
  const user = asUser();
  const call = async (path: Route, body?: unknown): Promise<JiraResponse> => {
    const res = await user.requestJira(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed };
  };
  return {
    getProject: (key) => call(route`/rest/api/3/project/${key}`),
    getMyPermissions: (key, permissions) =>
      call(route`/rest/api/3/mypermissions?projectKey=${key}&permissions=${permissions.join(',')}`),
    getVersion: (id) => call(route`/rest/api/3/version/${id}`),
    getProjectVersions: (key) => call(route`/rest/api/3/project/${key}/versions`),
    getFields: () => call(route`/rest/api/3/field`),
    searchJql: (body) => call(route`/rest/api/3/search/jql`, body),
  };
}

/** accountId and installContext are set by the Forge runtime, not by the page. */
const resolver = new Resolver();
const deps = { livePort: asUserPort };

resolver.define('provider.listReleases', ({ payload, context }: { payload: unknown; context: unknown }) =>
  handleListReleases(payload, context as ForgeContext, deps),
);

resolver.define('provider.importRelease', ({ payload, context }: { payload: unknown; context: unknown }) =>
  handleImportRelease(payload, context as ForgeContext, deps),
);

// ---- Live negotiation operations (src/live/engine.ts). ----

async function call(
  requester: ReturnType<typeof asApp> | ReturnType<typeof asUser>,
  path: Route,
  method = 'GET',
  body?: unknown,
): Promise<JiraResponse> {
  const res = await requester.requestJira(path, {
    method,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
}

const fieldsQuery = (fields: string[]) => fields.join(',');

/** App reads: baseline and portal checks. Customers cannot read the provider project themselves. */
const appReads: JiraAppReads = {
  getProject: (key) => call(asApp(), route`/rest/api/3/project/${key}`),
  getProjectVersions: (key) => call(asApp(), route`/rest/api/3/project/${key}/versions`),
  getIssue: (key, fields) => call(asApp(), route`/rest/api/3/issue/${key}?fields=${fieldsQuery(fields)}`),
  searchJql: (body) => call(asApp(), route`/rest/api/3/search/jql`, 'POST', body),
};

/** User calls: the provider role check and every Jira write, under the acting user's own permissions. */
const userCalls: JiraUserCalls = {
  getMyPermissions: (key, permissions) =>
    call(asUser(), route`/rest/api/3/mypermissions?projectKey=${key}&permissions=${permissions.join(',')}`),
  getIssue: (key, fields) => call(asUser(), route`/rest/api/3/issue/${key}?fields=${fieldsQuery(fields)}`),
  setFixVersions: (key, ids) =>
    call(asUser(), route`/rest/api/3/issue/${key}?notifyUsers=false`, 'PUT', { fields: { fixVersions: ids.map((id) => ({ id })) } }),
};

const kvPort: KvPort = {
  get: (key) => kvs.get(key),
  set: (key, value) => kvs.set(key, value),
  async setIfAbsent(key, value, ttlSeconds) {
    try {
      await kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: ttlSeconds, unit: 'SECONDS' } });
      return true;
    } catch (e) {
      // KVS rejects the write when the key exists; anything else is a real failure.
      const text = `${(e as { code?: string }).code ?? ''} ${(e as Error).message ?? ''}`;
      if (/exist|conflict|precondition|KEY_ALREADY/i.test(text)) return false;
      throw e;
    }
  },
  delete: (key) => kvs.delete(key),
};

const engine = createEngine({ store: createStore(kvPort), app: appReads, user: userCalls });

interface LiveContext {
  accountId?: string;
  cloudId?: string;
  extension?: { type?: string; project?: { key?: string }; request?: { key?: string } };
}

function callerFrom(context: unknown): CallerContext {
  const c = (context ?? {}) as LiveContext;
  return {
    accountId: c.accountId ?? null,
    siteId: c.cloudId ?? 'site',
    moduleType: c.extension?.type ?? null,
    projectKey: c.extension?.project?.key ?? null,
    portalRequestKey: c.extension?.request?.key ?? null,
  };
}

for (const op of engine.operations) {
  resolver.define(op, async ({ payload, context }: { payload: unknown; context: unknown }) => {
    try {
      return await engine.handle(op, payload, callerFrom(context));
    } catch (e) {
      // Logged without payloads or tokens; the caller sees a generic failure.
      console.error(`sela ${op} failed: ${(e as Error).message}`);
      return { ok: false, error: { code: 'VALIDATION', message: 'Sela could not complete this action. Try again.' } };
    }
  });
}

export const handler = resolver.getDefinitions();
