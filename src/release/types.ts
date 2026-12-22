// SCRUM-91 release import payload (SRS F1, PRD T8). Provider-only data: it
// carries issue keys, assignees and raw hours, so it must never reach the
// client portal. Reuses the shared SCRUM-81 types; src/shared/* is unchanged.
// Mapping to the shared IssueSnapshot happens at the boundary (boundary.ts).
import type { DataMode, Hours, IsoDateTime, ReleaseRef } from '../shared/types.ts';

/** Jira status category. 'unknown' when Jira sent none we recognise. */
export type StatusCategory = 'todo' | 'in_progress' | 'done' | 'unknown';

export type EstimateField = 'originalHours' | 'remainingHours' | 'storyPoints';

/**
 * Jira estimates for one issue. Each value is null when Jira has none, and its
 * name is listed in `unknown`. A missing value is never read as 0 (F1, N4); a
 * real 0 from Jira stays 0. Totals only: the per-skill split is provider input
 * in CapacityPlan, not something Jira knows.
 */
export interface ImportedEstimate {
  /** Original estimate in hours (Jira timeoriginalestimate / 3600). */
  originalHours: Hours;
  /** Remaining estimate in hours (Jira timeestimate / 3600). */
  remainingHours: Hours;
  /** Story points; null when the site has no story points field or the issue has none. */
  storyPoints: number | null;
  unknown: EstimateField[];
}

export interface ImportedLink {
  /** Jira link type name, e.g. "Blocks". */
  linkType: string;
  /** Seen from this issue: inward = "<this> is blocked by <issueKey>". */
  direction: 'inward' | 'outward';
  /** Jira's wording from this issue's side, e.g. "is blocked by". */
  relation: string;
  issueKey: string;
  /** readable: the other issue is in this import. unknown: outside it, not read (F1). */
  access: 'readable' | 'unknown';
}

export interface ImportedIssue {
  issueKey: string;
  issueId: string;
  summary: string;
  status: { name: string; category: StatusCategory };
  assignee: { accountId: string; displayName: string } | null;
  fixVersionIds: string[];
  estimate: ImportedEstimate;
  links: ImportedLink[];
  /** false when Jira returned no issuelinks field, so links are unknown (F1). */
  linksKnown: boolean;
  /** Issues this one depends on: inward "Blocks" links (this "is blocked by" them). */
  dependsOn: string[];
}

export const PROJECT_PERMISSIONS = ['BROWSE_PROJECTS', 'EDIT_ISSUES', 'SCHEDULE_ISSUES', 'ADMINISTER_PROJECTS'] as const;
export type ProjectPermission = (typeof PROJECT_PERMISSIONS)[number];

/**
 * The acting user, resolved on the server: Forge runtime account id, provider
 * role from src/access/provider.ts, and project permissions as Jira reports
 * them (null = not reported).
 */
export interface ActorAccess {
  accountId: string;
  role: 'provider';
  permissions: Record<ProjectPermission, boolean | null>;
}

export interface ReleaseOption extends ReleaseRef {
  released: boolean;
  archived: boolean;
}

export interface ReleaseImport {
  mode: DataMode;
  siteId: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  release: ReleaseOption;
  observedAt: IsoDateTime;
  actor: ActorAccess;
  /** Site-specific story points field ids (can be two); empty when none was found. */
  storyPointsFieldIds: string[];
  issues: ImportedIssue[];
  coverage: {
    pagesRead: number;
    issueCount: number;
    /** Issues with at least one unknown estimate value. */
    unknownEstimateCount: number;
    /** Links to issues outside this import. */
    unknownLinkCount: number;
    /** Issues whose links Jira did not return. */
    linksUnknownIssueCount: number;
  };
}

export type DenialReason =
  | 'unauthenticated'
  | 'wrong_module'
  | 'project_not_visible'
  | 'no_browse_permission'
  | 'not_provider'
  | 'release_not_visible'
  | 'release_not_in_project';

/** Explicit denial. Never an empty list that looks like success. */
export interface Denied {
  state: 'denied';
  reason: DenialReason;
  httpStatus: number | null;
  message: string;
}

/** Jira or input problem that is not a permission decision (5xx, 429, bad input). */
export interface Failed {
  state: 'failed';
  httpStatus: number | null;
  message: string;
}

export type ReleaseImportResult = { state: 'imported'; data: ReleaseImport } | Denied | Failed;

export type ReleaseListResult =
  | {
      state: 'listed';
      mode: DataMode;
      projectKey: string;
      projectName: string;
      actor: ActorAccess;
      releases: ReleaseOption[];
    }
  | Denied
  | Failed;

// ---- Jira read port. Read methods only: nothing here can write to Jira. ----

export interface JiraResponse {
  status: number;
  body: unknown;
}

export interface SearchJqlBody {
  jql: string;
  fields: string[];
  maxResults: number;
  nextPageToken?: string;
}

/** Live implementation lives in src/index.ts and calls Jira with api.asUser(). */
export interface JiraReadPort {
  getProject(projectKey: string): Promise<JiraResponse>;
  getMyPermissions(projectKey: string, permissions: readonly string[]): Promise<JiraResponse>;
  getVersion(versionId: string): Promise<JiraResponse>;
  getProjectVersions(projectKey: string): Promise<JiraResponse>;
  getFields(): Promise<JiraResponse>;
  /** POST /rest/api/3/search/jql (nextPageToken pagination). */
  searchJql(body: SearchJqlBody): Promise<JiraResponse>;
}

export interface LiveContext {
  siteId: string;
  projectKey: string;
  accountId: string;
  now: () => IsoDateTime;
}
