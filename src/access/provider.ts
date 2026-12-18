// Server-side provider check (SRS N1: check site, project, participant and
// action on every server request). The role is resolved here from server data,
// never from a field the caller sends (PRD §06: no role toggle).
//
// Proposed rule, pending team agreement: a Sela provider for a project is an
// account that Jira reports with both Browse Projects and Administer Projects
// in that project. Browse Projects alone (a teammate or viewer) is not enough.
// It needs no extra scope beyond read:jira-work. To change the rule, change
// isProvider() only; every provider.* operation goes through it.

/** Modules allowed to call provider.* operations. The JSM portal module is not. */
export const PROVIDER_MODULES: readonly string[] = ['sela-provider-page', 'sela-release-import'];
/** Module types allowed to call provider.* operations (resolver context extension.type). */
export const PROVIDER_MODULE_TYPES: readonly string[] = ['jira:projectPage'];

/**
 * Where the call came from. The Forge resolver reference lists `extension` but
 * not `moduleKey` in the resolver context, so the module type is the main
 * signal; a module key is checked too when present. When neither is present
 * the call is not rejected here: the provider role check in Jira, made as the
 * acting user, is the real enforcement, and it runs before any Jira data.
 */
export function providerModuleCheck(context: { moduleKey?: unknown; extension?: { type?: unknown } }): {
  allowed: boolean;
  seen: string;
} {
  const moduleKey = typeof context.moduleKey === 'string' ? context.moduleKey : null;
  const type = typeof context.extension?.type === 'string' ? context.extension.type : null;
  const seen = `module type ${type ?? 'none'}, module key ${moduleKey ?? 'none'}`;
  if (moduleKey !== null && !PROVIDER_MODULES.includes(moduleKey)) return { allowed: false, seen };
  if (type !== null && !PROVIDER_MODULE_TYPES.includes(type)) return { allowed: false, seen };
  return { allowed: true, seen };
}

/** The Jira project permissions the rule reads; null means Jira did not report it. */
export interface ProviderPermissionInput {
  BROWSE_PROJECTS: boolean | null;
  ADMINISTER_PROJECTS: boolean | null;
}

/** The one place that decides whether an account is a provider. Fails closed. */
export function isProvider(permissions: ProviderPermissionInput): boolean {
  return permissions.BROWSE_PROJECTS === true && permissions.ADMINISTER_PROJECTS === true;
}

/** Server-resolved provider identity; same shape as ConsentActor in src/consent. */
export interface ProviderActor {
  accountId: string;
  role: 'provider';
}
