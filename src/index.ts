// Forge resolver entry point (manifest.yml function "resolver").
// SCRUM-91 wires the release import. Every Jira call uses api.asUser(), never
// asApp(), so Jira enforces the acting user's own permissions (PRD §05, N1).
// Request handling and the N1 checks (calling module, server account and
// project, provider role) live in src/release/handlers.ts and src/access.
// Operations not defined here are not available yet (other workstreams).
import ResolverImport from '@forge/resolver';
import { asUser, route, type Route } from '@forge/api';
import { handleImportRelease, handleListReleases, type ForgeContext } from './release/handlers.ts';
import { handleForecastRelease } from './release/forecast.ts';
import type { JiraReadPort, JiraResponse } from './release/types.ts';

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

resolver.define('provider.forecastRelease', ({ payload, context }: { payload: unknown; context: unknown }) =>
  handleForecastRelease(payload, context as ForgeContext, deps),
);

export const handler = resolver.getDefinitions();
