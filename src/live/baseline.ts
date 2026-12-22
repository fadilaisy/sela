// Live baseline and capacity plan built from Jira (read as the app).
//
// From Jira: the source release (earliest unreleased version with a release
// date), the later release (the next unreleased version), every issue in the
// source release, the requested issue, statuses, "Blocks" links, fix versions
// and remaining estimates.
//
// Not in Jira, so Sela provider configuration: skill split, daily burn, spare
// hours, rates, purchasable hours, budget cap and provider locks. The defaults
// are the Atlas reference (src/fixtures/atlas.ts, User Guide §01), matched by
// issue summary. Every default that fills a gap is listed in capacityPlan.overrides
// so the provider can see it was not read from Jira.
import type { Baseline, CapacityPlan, Deliverable, IssueEffort, IssueSnapshot, IsoDate, ScheduledWork } from '../shared/types.ts';
import { expectOk, parseIssue, parseVersions, searchAll, type JiraAppReads, type JiraIssueLite, type JiraVersion, ISSUE_FIELDS } from './jira.ts';

export const LIVE_TIME_ZONE = 'America/New_York';

interface SkillProfile {
  /** Share of the remaining estimate that is backend work (rest is frontend). */
  backendShare: number;
  perDay: { backend: number; frontend: number };
}

/** Atlas reference by lower-case summary: [backend h, frontend h, backend/day, frontend/day]. */
const ATLAS_REFERENCE: Record<string, [number, number, number, number]> = {
  'saved filters': [10, 4, 2, 1],
  'usage insights': [12, 6, 2, 1],
  'team avatars': [2, 8, 1, 1],
  'bulk import': [8, 2, 1, 1],
  'custom themes': [0, 6, 0, 1],
  'email digests': [6, 4, 1, 1],
  'payment audit': [12, 6, 1, 1],
  'advanced reports': [16, 8, 0, 0],
};
const DEFAULT_PROFILE: SkillProfile = { backendShare: 0.5, perDay: { backend: 1, frontend: 1 } };
/** Provider locks of the Atlas reference, by summary. */
const LOCKED_SUMMARIES = ['payment audit'];

export const LIVE_CAPACITY_DEFAULTS = {
  currency: 'USD',
  ratePerHourMinor: 10000,
  spareHours: { backend: 2, frontend: 2 },
  budgetCapMinor: 0,
};

/** Opaque, stable deliverable id: the client must not see Jira issue keys (F10). */
export function deliverableId(issueKey: string): string {
  let h = 0x811c9dc5;
  for (const ch of issueKey) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return `D-${h.toString(36)}`;
}

function profileFor(summary: string): { profile: SkillProfile; reference: boolean } {
  const ref = ATLAS_REFERENCE[summary.trim().toLowerCase()];
  if (!ref) return { profile: DEFAULT_PROFILE, reference: false };
  const total = ref[0] + ref[1];
  return { profile: { backendShare: total ? ref[0] / total : 0.5, perDay: { backend: ref[2], frontend: ref[3] } }, reference: true };
}

/** Splits total hours by the profile into whole hours per skill. Unknown stays unknown. */
function split(total: number | null, p: SkillProfile): { backend: number | null; frontend: number | null } {
  if (total === null) return { backend: null, frontend: null };
  const backend = Math.round(total * p.backendShare);
  return { backend, frontend: Math.max(0, Math.round(total) - backend) };
}

export function dateInZone(ms: number, timeZone = LIVE_TIME_ZONE): IsoDate {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function daysBetween(from: IsoDate, to: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = Date.parse(`${from}T00:00:00Z`); d <= Date.parse(`${to}T00:00:00Z`); d += 86_400_000) {
    out.push(new Date(d).toISOString().slice(0, 10));
  }
  return out;
}

function schedule(days: IsoDate[], h: { backend: number | null; frontend: number | null }, perDay: SkillProfile['perDay']): ScheduledWork[] | null {
  if (h.backend === null || h.frontend === null) return null;
  const out: ScheduledWork[] = [];
  let b = h.backend;
  let f = h.frontend;
  for (const date of days) {
    const db = Math.min(perDay.backend, b);
    const df = Math.min(perDay.frontend, f);
    b -= db;
    f -= df;
    if (db || df) out.push({ date, hours: { backend: db, frontend: df } });
  }
  return out;
}

export interface ReleasePair {
  source: JiraVersion;
  later: JiraVersion;
}

export function pickReleases(versions: JiraVersion[]): ReleasePair | null {
  const open = versions.filter((v) => !v.released && !v.archived);
  const dated = open.filter((v) => v.releaseDate).sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!));
  const source = dated[0];
  if (!source) return null;
  const rest = open.filter((v) => v.id !== source.id);
  const later =
    rest.filter((v) => v.releaseDate && v.releaseDate > source.releaseDate!).sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))[0] ??
    rest.find((v) => !v.releaseDate);
  return later ? { source, later } : null;
}

export interface LiveSnapshot {
  baseline: Baseline;
  capacityPlan: CapacityPlan;
}

export interface BuildInput {
  siteId: string;
  projectKey: string;
  requestId: string;
  requestedIssueKey: string;
  nowMs: number;
  /** Freeze the calendar of an existing plan on refresh, so a new day is not a material change. */
  frozen?: { asOf: IsoDate; workingDays: IsoDate[] | null; providerLocks: string[]; releases: { sourceId: string; laterId: string } };
}

export async function buildLiveSnapshot(app: JiraAppReads, input: BuildInput): Promise<LiveSnapshot> {
  const project = expectOk(await app.getProject(input.projectKey), `project ${input.projectKey}`) as { name?: string };
  const versions = parseVersions(expectOk(await app.getProjectVersions(input.projectKey), 'the project releases'));
  let pair: ReleasePair | null;
  if (input.frozen) {
    const s = versions.find((v) => v.id === input.frozen!.releases.sourceId);
    const l = versions.find((v) => v.id === input.frozen!.releases.laterId);
    pair = s && l ? { source: s, later: l } : null;
    if (!pair) throw new Error('A release this request was priced against no longer exists in Jira.');
  } else {
    pair = pickReleases(versions);
    if (!pair) {
      throw new Error(`Project ${input.projectKey} needs an unreleased version with a release date and a later unreleased version.`);
    }
  }
  const { source, later } = pair;
  const inRelease = await searchAll(app, `project = "${input.projectKey}" AND fixVersion = ${source.id} ORDER BY key ASC`);
  const reqRes = await app.getIssue(input.requestedIssueKey, ISSUE_FIELDS);
  const requested = parseIssue(expectOk(reqRes, `issue ${input.requestedIssueKey}`));
  const all: JiraIssueLite[] = [...inRelease.filter((i) => i.key !== requested.key), requested];
  const known = new Set(all.map((i) => i.key));

  const asOf = input.frozen?.asOf ?? dateInZone(input.nowMs);
  const workingDays = input.frozen ? input.frozen.workingDays : source.releaseDate! >= asOf ? daysBetween(asOf, source.releaseDate!) : null;
  const observedAt = new Date(input.nowMs).toISOString();
  const overrides: CapacityPlan['overrides'] = [];

  const issues: IssueSnapshot[] = all.map((i) => ({
    issueKey: i.key,
    summary: i.summary,
    statusCategory: i.statusCategory,
    fixVersionIds: [...i.fixVersionIds].sort(),
    dependsOn: [...i.blockedBy].sort(),
    access: 'readable',
  }));
  // Links to issues outside this release are kept, marked unknown (F1).
  for (const i of issues) {
    for (const dep of i.dependsOn) {
      if (!known.has(dep) && !issues.some((x) => x.issueKey === dep)) {
        issues.push({ issueKey: dep, summary: dep, statusCategory: 'todo', fixVersionIds: [], dependsOn: [], access: 'unknown' });
      }
    }
  }
  const deliverables: Deliverable[] = all.map((i) => ({
    id: deliverableId(i.key),
    name: i.summary,
    issueKeys: [i.key],
    releaseId: i.key === requested.key ? null : source.id,
    status: i.statusCategory === 'done' ? 'done' : i.statusCategory === 'in_progress' ? 'in_progress' : 'planned',
  }));

  const efforts: IssueEffort[] = inRelease
    .filter((i) => i.key !== requested.key)
    .map((i) => {
      const { profile, reference } = profileFor(i.summary);
      if (!reference) {
        overrides.push({ path: `issues.${i.key}.skillSplit`, originalValue: null, value: DEFAULT_PROFILE, confirmedBy: 'sela-default', confirmedAt: observedAt });
      }
      const h = i.statusCategory === 'done' ? { backend: 0, frontend: 0 } : split(i.remainingHours, profile);
      return {
        issueKey: i.key,
        remainingHours: h,
        schedule: workingDays ? schedule(workingDays, h, profile.perDay) : null,
        cancellationHours: { backend: 0, frontend: 0 },
      };
    });

  const { profile: reqProfile } = profileFor(requested.summary);
  let reqHours = split(requested.remainingHours, reqProfile);
  if (reqHours.backend === null) {
    const ref = ATLAS_REFERENCE[requested.summary.trim().toLowerCase()];
    if (ref) {
      reqHours = { backend: ref[0], frontend: ref[1] };
      overrides.push({ path: 'requested.hours', originalValue: null, value: reqHours, confirmedBy: 'sela-default', confirmedAt: observedAt });
    }
  }

  const locks =
    input.frozen?.providerLocks ??
    inRelease.filter((i) => LOCKED_SUMMARIES.includes(i.summary.trim().toLowerCase())).map((i) => i.key);
  const usd = (minor: number) => ({ currency: LIVE_CAPACITY_DEFAULTS.currency, minor });
  const baselineId = `BL-${input.requestId}`;

  const baseline: Baseline = {
    id: baselineId,
    version: 1,
    mode: 'live',
    siteId: input.siteId,
    projectKey: input.projectKey,
    projectName: project.name ?? input.projectKey,
    sourceRelease: { id: source.id, name: source.name, releaseDate: source.releaseDate },
    laterRelease: { id: later.id, name: later.name, releaseDate: later.releaseDate },
    targetDate: source.releaseDate!,
    timeZone: LIVE_TIME_ZONE,
    observedAt,
    issues,
    deliverables,
    agreedPrice: null,
  };
  const capacityPlan: CapacityPlan = {
    id: `CP-${input.requestId}`,
    baselineId,
    baselineVersion: 1,
    asOf,
    workingDays,
    skills: ['backend', 'frontend'],
    spareHours: { ...LIVE_CAPACITY_DEFAULTS.spareHours },
    rates: { backend: usd(LIVE_CAPACITY_DEFAULTS.ratePerHourMinor), frontend: usd(LIVE_CAPACITY_DEFAULTS.ratePerHourMinor) },
    purchasableHours: { backend: reqHours.backend, frontend: reqHours.frontend },
    budgetCap: usd(LIVE_CAPACITY_DEFAULTS.budgetCapMinor),
    currency: LIVE_CAPACITY_DEFAULTS.currency,
    providerLocks: locks,
    requested: { issueKey: requested.key, hours: reqHours },
    issues: efforts,
    overrides,
    internalNotes: ['Skill split, daily burn, spare hours and rates are Sela provider settings (Atlas reference); Jira supplies issues, releases, links and remaining estimates.'],
  };
  return { baseline, capacityPlan };
}

/** True when Jira's live values differ from what the stored snapshot holds. */
export function jiraChanged(stored: LiveSnapshot, fresh: LiveSnapshot): string[] {
  const out: string[] = [];
  const freshIssues = new Map(fresh.baseline.issues.map((i) => [i.issueKey, i]));
  for (const s of stored.baseline.issues) {
    const f = freshIssues.get(s.issueKey);
    if (!f) {
      out.push(`${s.issueKey} left the release`);
      continue;
    }
    if (s.fixVersionIds.join() !== f.fixVersionIds.join()) out.push(`${s.issueKey} release changed`);
    if (s.statusCategory !== f.statusCategory) out.push(`${s.issueKey} status changed`);
    if (s.dependsOn.join() !== f.dependsOn.join()) out.push(`${s.issueKey} dependencies changed`);
  }
  for (const f of fresh.baseline.issues) {
    if (!stored.baseline.issues.some((s) => s.issueKey === f.issueKey)) out.push(`${f.issueKey} joined the release`);
  }
  const freshEffort = new Map(fresh.capacityPlan.issues.map((e) => [e.issueKey, e]));
  for (const e of stored.capacityPlan?.issues ?? []) {
    const f = freshEffort.get(e.issueKey);
    if (f && JSON.stringify(e.remainingHours) !== JSON.stringify(f.remainingHours)) out.push(`${e.issueKey} estimate changed`);
  }
  if (JSON.stringify(stored.capacityPlan?.requested.hours) !== JSON.stringify(fresh.capacityPlan.requested.hours)) {
    out.push('requested work estimate changed');
  }
  return out;
}
