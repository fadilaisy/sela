// Request handling for provider.listReleases and provider.importRelease,
// kept free of @forge/* so it can be unit tested. src/index.ts wires it to the
// Forge resolver and the asUser() port.
//
// N1 order on every call: calling module is not a non-provider module -> server
// context has an account and a project -> mode -> source. The live source then
// checks the provider role in Jira (src/access/provider.ts) before any release
// or issue data. Nothing in the payload can set the account, project or role.
import { providerModuleCheck } from '../access/provider.ts';
import { parseMode, releaseSourceFor } from './source.ts';
import type { Denied, Failed, JiraReadPort, LiveContext, ReleaseImportResult, ReleaseListResult } from './types.ts';

/** Fields of the Forge resolver context this module reads. accountId comes from the runtime. */
export interface ForgeContext {
  accountId?: string;
  cloudId?: string;
  installContext?: string;
  moduleKey?: string;
  extension?: { type?: string; project?: { key?: string } };
}

const invalid = (message: string): Failed => ({ state: 'failed', httpStatus: null, message });

const wrongModule = (seen: string): Denied => ({
  state: 'denied',
  reason: 'wrong_module',
  httpStatus: null,
  message: `Provider operations are only available from the Sela project pages (received ${seen})`,
});

function liveContext(context: ForgeContext, now: () => string): LiveContext | null {
  const projectKey = context.extension?.project?.key;
  if (!projectKey || !context.accountId) return null;
  return {
    siteId: context.cloudId ?? context.installContext ?? 'unknown-site',
    projectKey,
    accountId: context.accountId,
    now,
  };
}

export interface HandlerDeps {
  livePort: () => JiraReadPort;
  now?: () => string;
}

const nowIso = () => new Date().toISOString();

export async function handleListReleases(
  payload: unknown,
  context: ForgeContext,
  deps: HandlerDeps,
): Promise<ReleaseListResult> {
  const from = providerModuleCheck(context);
  if (!from.allowed) return wrongModule(from.seen);
  const ctx = liveContext(context, deps.now ?? nowIso);
  if (!ctx) return invalid('Open Sela from a Jira project page');
  const mode = parseMode((payload as { mode?: unknown } | undefined)?.mode);
  if (!mode) return invalid('mode must be "sample" or "live"');
  return releaseSourceFor(mode, ctx, deps.livePort).listReleases();
}

export async function handleImportRelease(
  payload: unknown,
  context: ForgeContext,
  deps: HandlerDeps,
): Promise<ReleaseImportResult> {
  const from = providerModuleCheck(context);
  if (!from.allowed) return wrongModule(from.seen);
  const ctx = liveContext(context, deps.now ?? nowIso);
  if (!ctx) return invalid('Open Sela from a Jira project page');
  const p = (payload ?? {}) as { mode?: unknown; versionId?: unknown };
  const mode = parseMode(p.mode);
  if (!mode) return invalid('mode must be "sample" or "live"');
  if (typeof p.versionId !== 'string') return invalid('versionId is required');
  return releaseSourceFor(mode, ctx, deps.livePort).importRelease(p.versionId);
}
