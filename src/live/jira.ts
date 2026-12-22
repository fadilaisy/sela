// Jira access for live mode. Two ports, wired in src/index.ts:
// - app reads (api.asApp): building the baseline, reading the JSM request and its
//   reporter. Used for customers too, who cannot read the provider project.
// - user calls (api.asUser): the provider role check and every Jira write, so
//   Jira applies the acting provider's own permissions to each edit (N1).
// Nothing here decides access; src/live/engine.ts does, before any call.

export interface JiraResponse {
  status: number;
  body: unknown;
}

export interface JiraAppReads {
  getProject(projectKey: string): Promise<JiraResponse>;
  getProjectVersions(projectKey: string): Promise<JiraResponse>;
  getIssue(issueKey: string, fields: string[]): Promise<JiraResponse>;
  /** POST /rest/api/3/search/jql */
  searchJql(body: { jql: string; fields: string[]; maxResults: number; nextPageToken?: string }): Promise<JiraResponse>;
}

export interface JiraUserCalls {
  getMyPermissions(projectKey: string, permissions: readonly string[]): Promise<JiraResponse>;
  /** PUT /rest/api/3/issue/{key} with fields.fixVersions. */
  setFixVersions(issueKey: string, versionIds: string[]): Promise<JiraResponse>;
  getIssue(issueKey: string, fields: string[]): Promise<JiraResponse>;
}

export interface JiraVersion {
  id: string;
  name: string;
  releaseDate: string | null;
  released: boolean;
  archived: boolean;
}

export interface JiraIssueLite {
  key: string;
  summary: string;
  statusCategory: 'todo' | 'in_progress' | 'done';
  fixVersionIds: string[];
  /** Remaining estimate in hours; null when Jira has none (never 0 for unknown). */
  remainingHours: number | null;
  /** Inward "Blocks" links: issues this one is blocked by. */
  blockedBy: string[];
  /** Keys of every linked issue, any type or direction. */
  linked: string[];
  reporterAccountId: string | null;
  reporterName: string | null;
  projectKey: string | null;
}

export class JiraError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function expectOk(res: JiraResponse, what: string): unknown {
  if (res.status >= 200 && res.status < 300) return res.body;
  const msgs = obj(res.body).errorMessages;
  const detail = Array.isArray(msgs) && msgs.length ? `: ${msgs.join('; ')}` : '';
  throw new JiraError(`Jira refused ${what} (HTTP ${res.status})${detail}`, res.status);
}

export const ISSUE_FIELDS = ['summary', 'status', 'fixVersions', 'issuelinks', 'timeestimate', 'reporter', 'project'];

export function parseIssue(raw: unknown): JiraIssueLite {
  const r = obj(raw);
  const f = obj(r.fields);
  const cat = str(obj(obj(f.status).statusCategory).key);
  const est = f.timeestimate;
  const links = Array.isArray(f.issuelinks) ? f.issuelinks.map(obj) : [];
  const blockedBy: string[] = [];
  const linked: string[] = [];
  for (const l of links) {
    const inward = str(obj(l.inwardIssue).key);
    const outward = str(obj(l.outwardIssue).key);
    if (inward) linked.push(inward);
    if (outward) linked.push(outward);
    if (inward && str(obj(l.type).name) === 'Blocks') blockedBy.push(inward);
  }
  const reporter = obj(f.reporter);
  return {
    key: str(r.key) ?? '',
    summary: str(f.summary) ?? '',
    statusCategory: cat === 'done' ? 'done' : cat === 'indeterminate' ? 'in_progress' : 'todo',
    fixVersionIds: Array.isArray(f.fixVersions) ? f.fixVersions.map((v) => str(obj(v).id)).filter((x): x is string => !!x) : [],
    remainingHours: typeof est === 'number' ? est / 3600 : null,
    blockedBy,
    linked,
    reporterAccountId: str(reporter.accountId),
    reporterName: str(reporter.displayName),
    projectKey: str(obj(f.project).key),
  };
}

export function parseVersions(raw: unknown): JiraVersion[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(obj).map((v) => ({
    id: String(v.id ?? ''),
    name: str(v.name) ?? '',
    releaseDate: str(v.releaseDate),
    released: v.released === true,
    archived: v.archived === true,
  }));
}

export async function searchAll(app: JiraAppReads, jql: string, fields = ISSUE_FIELDS, cap = 500): Promise<JiraIssueLite[]> {
  const out: JiraIssueLite[] = [];
  let token: string | undefined;
  do {
    const body = obj(expectOk(await app.searchJql({ jql, fields, maxResults: 100, ...(token ? { nextPageToken: token } : {}) }), 'the issue search'));
    const issues = Array.isArray(body.issues) ? body.issues : [];
    out.push(...issues.map(parseIssue));
    token = str(body.nextPageToken) ?? undefined;
  } while (token && out.length < cap);
  return out;
}

/** JQL string literal: quotes and backslashes escaped. */
export const jqlString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
