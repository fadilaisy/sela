// Live release import (SRS F1, PRD §05 "Read Jira through the acting user's
// permissions"). Every call goes through the JiraReadPort, which src/index.ts
// builds on api.asUser(), so Jira enforces the acting user's own permissions.
//
// Order: project visible -> Browse Projects granted -> release in this project
// -> search every page. An empty release counts as success only after the
// access check passed. Statuses are classified by code, never by error text.
import type {
  ActorAccess,
  Denied,
  DenialReason,
  Failed,
  ImportedEstimate,
  ImportedIssue,
  ImportedLink,
  JiraReadPort,
  JiraResponse,
  LiveContext,
  ReleaseImportResult,
  ReleaseListResult,
  ReleaseOption,
  StatusCategory,
} from './types.ts';
import { PROJECT_PERMISSIONS } from './types.ts';
import { isProvider } from '../access/provider.ts';

export const PAGE_SIZE = 100;
/** Hard stop so a bad token can never loop forever (100 x 100 issues). */
export const MAX_PAGES = 100;
const STORY_POINTS_SCHEMA = 'com.pyxis.greenhopper.jira:jsw-story-points';
const STORY_POINTS_NAMES = ['story points', 'story point estimate'];
const BASE_FIELDS = ['summary', 'status', 'assignee', 'fixVersions', 'issuelinks', 'timeoriginalestimate', 'timeestimate'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);
const okStatus = (s: number) => s >= 200 && s < 300;

const denied = (reason: DenialReason, httpStatus: number | null, message: string): Denied => ({
  state: 'denied',
  reason,
  httpStatus,
  message,
});
const failed = (httpStatus: number | null, message: string): Failed => ({ state: 'failed', httpStatus, message });

/** 401 -> unauthenticated, 403/404 -> the given denial, other non-2xx -> failed, 2xx -> null. */
function classify(res: JiraResponse, onHidden: DenialReason, what: string): Denied | Failed | null {
  if (okStatus(res.status)) return null;
  if (res.status === 401) return denied('unauthenticated', 401, `Jira did not accept the acting user while reading ${what}`);
  if (res.status === 403 || res.status === 404) return denied(onHidden, res.status, `Jira hides ${what} from you`);
  return failed(res.status, `Jira returned ${res.status} while reading ${what}`);
}

interface ProjectAccess {
  ok: true;
  project: { id: string; key: string; name: string };
  actor: ActorAccess;
}

/**
 * Project visible, Browse Projects granted, and the acting user is a Sela
 * provider for this project (N1, src/access/provider.ts). Fails closed. Runs
 * before any release or issue data is read, for both list and import.
 */
export async function checkProjectAccess(
  port: JiraReadPort,
  projectKey: string,
  accountId: string,
): Promise<ProjectAccess | Denied | Failed> {
  const p = await port.getProject(projectKey);
  const pErr = classify(p, 'project_not_visible', `project ${projectKey}`);
  if (pErr) return pErr;
  const body = isObj(p.body) ? p.body : {};
  const id = str(body.id);
  const key = str(body.key);
  if (!id || !/^\d+$/.test(id) || !key) return failed(p.status, `Jira returned no id for project ${projectKey}`);

  const perm = await port.getMyPermissions(projectKey, PROJECT_PERMISSIONS);
  const permErr = classify(perm, 'project_not_visible', `your permissions in ${projectKey}`);
  if (permErr) return permErr;
  const reported = isObj(perm.body) && isObj(perm.body.permissions) ? perm.body.permissions : {};
  const permissions = Object.fromEntries(
    PROJECT_PERMISSIONS.map((name) => {
      const entry = reported[name];
      return [name, isObj(entry) && typeof entry.havePermission === 'boolean' ? entry.havePermission : null];
    }),
  ) as ActorAccess['permissions'];
  // null (not reported) is treated as no permission.
  if (permissions.BROWSE_PROJECTS !== true) {
    return denied('no_browse_permission', perm.status, `You do not have Browse Projects in ${projectKey}`);
  }
  if (!isProvider(permissions)) {
    return denied('not_provider', perm.status, `Your account is not a Sela provider for ${projectKey}`);
  }
  return {
    ok: true,
    project: { id, key, name: str(body.name) ?? key },
    actor: { accountId, role: 'provider', permissions },
  };
}

function toReleaseOption(v: Obj): ReleaseOption | null {
  const id = str(v.id);
  const name = str(v.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    releaseDate: str(v.releaseDate),
    released: v.released === true,
    archived: v.archived === true,
  };
}

/** F9 "select one release": releases the acting user can see in this project. */
export async function listLiveReleases(port: JiraReadPort, ctx: LiveContext): Promise<ReleaseListResult> {
  const access = await checkProjectAccess(port, ctx.projectKey, ctx.accountId);
  if (!('ok' in access)) return access;
  const res = await port.getProjectVersions(access.project.key);
  const err = classify(res, 'project_not_visible', `releases of ${access.project.key}`);
  if (err) return err;
  if (!Array.isArray(res.body)) return failed(res.status, 'Jira returned no release list');
  const releases = res.body.filter(isObj).map(toReleaseOption).filter((r): r is ReleaseOption => r !== null);
  return {
    state: 'listed',
    mode: 'live',
    projectKey: access.project.key,
    projectName: access.project.name,
    actor: access.actor,
    releases,
  };
}

function hoursFromSeconds(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v / 3600 : null;
}

function statusCategory(status: unknown): StatusCategory {
  const key = isObj(status) && isObj(status.statusCategory) ? status.statusCategory.key : null;
  if (key === 'new') return 'todo';
  if (key === 'indeterminate') return 'in_progress';
  if (key === 'done') return 'done';
  return 'unknown';
}

function estimateOf(fields: Obj, storyPointsFieldIds: string[]): ImportedEstimate {
  const originalHours = hoursFromSeconds(fields.timeoriginalestimate);
  const remainingHours = hoursFromSeconds(fields.timeestimate);
  // Sites can have both "Story Points" (company-managed) and "Story point
  // estimate" (team-managed); take the first numeric value.
  let storyPoints: number | null = null;
  for (const id of storyPointsFieldIds) {
    const sp = fields[id];
    if (typeof sp === 'number' && Number.isFinite(sp)) {
      storyPoints = sp;
      break;
    }
  }
  const unknown: ImportedEstimate['unknown'] = [];
  if (originalHours === null) unknown.push('originalHours');
  if (remainingHours === null) unknown.push('remainingHours');
  if (storyPoints === null) unknown.push('storyPoints');
  return { originalHours, remainingHours, storyPoints, unknown };
}

function linksOf(fields: Obj): { links: ImportedLink[]; linksKnown: boolean } {
  if (!Array.isArray(fields.issuelinks)) return { links: [], linksKnown: false };
  const links: ImportedLink[] = [];
  for (const link of fields.issuelinks) {
    if (!isObj(link)) continue;
    const type = isObj(link.type) ? link.type : {};
    const linkType = str(type.name) ?? 'unknown';
    // On this issue, an entry with inwardIssue reads "<this> <type.inward> <other>",
    // e.g. "is blocked by"; one with outwardIssue reads "<this> <type.outward> <other>".
    for (const [side, direction] of [['inwardIssue', 'inward'], ['outwardIssue', 'outward']] as const) {
      const other = link[side];
      const issueKey = isObj(other) ? str(other.key) : null;
      if (!issueKey) continue;
      links.push({
        linkType,
        direction,
        relation: str(type[direction]) ?? linkType,
        issueKey,
        access: 'unknown', // set to readable below when the other issue is in this import
      });
    }
  }
  return { links, linksKnown: true };
}

function toIssue(raw: Obj, storyPointsFieldIds: string[]): ImportedIssue | null {
  const issueKey = str(raw.key);
  const issueId = str(raw.id);
  if (!issueKey || !issueId) return null;
  const fields = isObj(raw.fields) ? raw.fields : {};
  const status = isObj(fields.status) ? fields.status : {};
  const assignee = isObj(fields.assignee) ? fields.assignee : null;
  const { links, linksKnown } = linksOf(fields);
  return {
    issueKey,
    issueId,
    summary: str(fields.summary) ?? '',
    status: { name: str(status.name) ?? 'Unknown', category: statusCategory(status) },
    assignee:
      assignee && str(assignee.accountId)
        ? { accountId: str(assignee.accountId)!, displayName: str(assignee.displayName) ?? '' }
        : null,
    fixVersionIds: Array.isArray(fields.fixVersions)
      ? fields.fixVersions.filter(isObj).map((v) => str(v.id)).filter((v): v is string => v !== null)
      : [],
    estimate: estimateOf(fields, storyPointsFieldIds),
    links,
    linksKnown,
    dependsOn: links.filter((l) => l.linkType === 'Blocks' && l.direction === 'inward').map((l) => l.issueKey),
  };
}

/** Story points field ids differ per site; look them up instead of hardcoding them. */
async function findStoryPointsFields(port: JiraReadPort): Promise<string[]> {
  const res = await port.getFields();
  if (!okStatus(res.status) || !Array.isArray(res.body)) return []; // stays unknown, not fatal
  const ids: string[] = [];
  for (const f of res.body.filter(isObj)) {
    const id = str(f.id);
    const bySchema = isObj(f.schema) && f.schema.custom === STORY_POINTS_SCHEMA;
    const byName = STORY_POINTS_NAMES.includes((str(f.name) ?? '').toLowerCase());
    if (id && (bySchema || byName) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Import every issue in one release, as the acting user. */
export async function importLiveRelease(
  port: JiraReadPort,
  ctx: LiveContext,
  versionId: string,
): Promise<ReleaseImportResult> {
  // The id goes into JQL, so only plain numeric ids are accepted.
  if (!/^\d{1,18}$/.test(versionId)) return failed(null, 'Release id must be a numeric Jira version id');

  const access = await checkProjectAccess(port, ctx.projectKey, ctx.accountId);
  if (!('ok' in access)) return access;
  const { project, actor } = access;

  const v = await port.getVersion(versionId);
  const vErr = classify(v, 'release_not_visible', `release ${versionId}`);
  if (vErr) return vErr;
  const version = isObj(v.body) ? v.body : {};
  const release = toReleaseOption(version);
  if (!release || release.id !== versionId) return failed(v.status, `Jira did not return the requested release ${versionId}`);
  if (str(version.projectId) !== project.id) {
    return denied('release_not_in_project', v.status, `Release ${release.name} is not in project ${project.key}`);
  }

  const storyPointsFieldIds = await findStoryPointsFields(port);
  const fields = [...BASE_FIELDS, ...storyPointsFieldIds];
  const jql = `project = ${project.id} AND fixVersion = ${release.id} ORDER BY key ASC`;

  const issues: ImportedIssue[] = [];
  const seenTokens = new Set<string>();
  const seenIssues = new Set<string>();
  let nextPageToken: string | undefined;
  let pagesRead = 0;
  for (;;) {
    if (pagesRead >= MAX_PAGES) return failed(null, `Release has more than ${MAX_PAGES} pages of issues`);
    const res = await port.searchJql({ jql, fields, maxResults: PAGE_SIZE, ...(nextPageToken ? { nextPageToken } : {}) });
    if (res.status === 400) {
      // Jira answers some permission problems in JQL with 400. Re-check access
      // so a hidden project is reported as denied, not as a failed query.
      const recheck = await checkProjectAccess(port, ctx.projectKey, ctx.accountId);
      if (!('ok' in recheck)) return recheck;
      return failed(400, 'Jira rejected the release search');
    }
    const err = classify(res, 'project_not_visible', `issues in ${release.name}`);
    if (err) return err;
    const body = isObj(res.body) ? res.body : {};
    if (!Array.isArray(body.issues)) return failed(res.status, 'Jira search returned no issue list');
    pagesRead++;
    for (const raw of body.issues) {
      const issue = isObj(raw) ? toIssue(raw, storyPointsFieldIds) : null;
      if (!issue) return failed(res.status, 'Jira returned an issue without an id or key');
      if (seenIssues.has(issue.issueId)) return failed(res.status, 'Jira returned the same issue on multiple rows');
      seenIssues.add(issue.issueId);
      issues.push(issue);
    }
    const token = typeof body.nextPageToken === 'string' ? body.nextPageToken.trim() : '';
    if (body.isLast === true) break;
    if (!token) {
      if (body.isLast === false) return failed(res.status, 'Jira reported more issues without a page token');
      break;
    }
    if (seenTokens.has(token)) return failed(res.status, 'Jira repeated a page token');
    seenTokens.add(token);
    nextPageToken = token;
  }

  const keys = new Set(issues.map((i) => i.issueKey));
  for (const issue of issues) for (const link of issue.links) link.access = keys.has(link.issueKey) ? 'readable' : 'unknown';

  return {
    state: 'imported',
    data: {
      mode: 'live',
      siteId: ctx.siteId,
      projectId: project.id,
      projectKey: project.key,
      projectName: project.name,
      release,
      observedAt: ctx.now(),
      actor,
      storyPointsFieldIds,
      issues,
      coverage: {
        pagesRead,
        issueCount: issues.length,
        unknownEstimateCount: issues.filter((i) => i.estimate.unknown.length > 0).length,
        unknownLinkCount: issues.reduce((n, i) => n + i.links.filter((l) => l.access === 'unknown').length, 0),
        linksUnknownIssueCount: issues.filter((i) => !i.linksKnown).length,
      },
    },
  };
}
