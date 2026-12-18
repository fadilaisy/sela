// Forge resolver entry point (manifest.yml function "resolver").
// SCRUM-91 wires the release import. Every Jira call uses api.asUser(), never
// asApp(), so Jira enforces the acting user's own permissions (PRD §05, N1).
// The project key comes from the page context, not from the caller's payload.
// Operations not defined here are not available yet (other workstreams).
import ResolverImport from '@forge/resolver';
import { asUser, route, type Route } from '@forge/api';
import { parseMode, releaseSourceFor } from './release/source.ts';
import type { Failed, JiraReadPort, JiraResponse, LiveContext } from './release/types.ts';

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
interface ForgeContext {
  accountId?: string;
  cloudId?: string;
  installContext?: string;
  extension?: { project?: { key?: string } };
}

const invalid = (message: string): Failed => ({ state: 'failed', httpStatus: null, message });

function liveContext(context: ForgeContext): LiveContext | null {
  const projectKey = context.extension?.project?.key;
  if (!projectKey || !context.accountId) return null;
  return {
    siteId: context.cloudId ?? context.installContext ?? 'unknown-site',
    projectKey,
    accountId: context.accountId,
    now: () => new Date().toISOString(),
  };
}

const resolver = new Resolver();

resolver.define('provider.listReleases', async ({ payload, context }: { payload: unknown; context: unknown }) => {
  const mode = parseMode((payload as { mode?: unknown } | undefined)?.mode);
  const ctx = liveContext(context as ForgeContext);
  if (!mode) return invalid('mode must be "sample" or "live"');
  if (!ctx) return invalid('Open Sela from a Jira project page');
  return releaseSourceFor(mode, ctx, asUserPort).listReleases();
});

resolver.define('provider.importRelease', async ({ payload, context }: { payload: unknown; context: unknown }) => {
  const p = (payload ?? {}) as { mode?: unknown; versionId?: unknown };
  const mode = parseMode(p.mode);
  const ctx = liveContext(context as ForgeContext);
  if (!mode) return invalid('mode must be "sample" or "live"');
  if (!ctx) return invalid('Open Sela from a Jira project page');
  if (typeof p.versionId !== 'string') return invalid('versionId is required');
  return releaseSourceFor(mode, ctx, asUserPort).importRelease(p.versionId);
});

export const handler = resolver.getDefinitions();
