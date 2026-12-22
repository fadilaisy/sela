// Sample release import (SRS §01, PRD T8). Built only from the Atlas fixture:
// no Jira port, no network. A fresh copy per call, so a reset is a new call.
import { atlasProviderView } from '../fixtures/atlas.ts';
import type { Hours, SkillHours } from '../shared/types.ts';
import type { ImportedIssue, ReleaseImport, ReleaseImportResult, ReleaseListResult } from './types.ts';

const SAMPLE_ACTOR = {
  accountId: 'sample-provider-freelancer',
  role: 'provider' as const,
  permissions: { BROWSE_PROJECTS: true, EDIT_ISSUES: true, SCHEDULE_ISSUES: true, ADMINISTER_PROJECTS: true },
};

/** Total of the per-skill hours; unknown if any skill is unknown or there is no entry. */
function totalHours(hours: SkillHours | undefined): Hours {
  if (!hours) return null;
  let sum = 0;
  for (const h of Object.values(hours)) {
    if (h === null) return null;
    sum += h;
  }
  return sum;
}

const STATUS_NAME = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' } as const;

export function sampleReleaseImport(): ReleaseImport {
  const { baseline, capacityPlan } = atlasProviderView();
  const release = baseline.sourceRelease;
  const issues: ImportedIssue[] = baseline.issues
    .filter((i) => i.fixVersionIds.includes(release.id))
    .map((i, n) => {
      const remainingHours = totalHours(capacityPlan?.issues.find((e) => e.issueKey === i.issueKey)?.remainingHours);
      return {
        issueKey: i.issueKey,
        issueId: `sample-${n + 1}`,
        summary: i.summary,
        status: { name: STATUS_NAME[i.statusCategory], category: i.statusCategory },
        assignee: null,
        fixVersionIds: [...i.fixVersionIds],
        // The fixture has remaining hours only; the rest stays unknown.
        estimate: {
          originalHours: null,
          remainingHours,
          storyPoints: null,
          unknown: remainingHours === null ? ['originalHours', 'remainingHours', 'storyPoints'] : ['originalHours', 'storyPoints'],
        },
        links: [],
        linksKnown: true,
        dependsOn: [...i.dependsOn],
      };
    });
  return {
    mode: 'sample',
    siteId: baseline.siteId,
    projectId: 'sample-project',
    projectKey: baseline.projectKey,
    projectName: baseline.projectName,
    release: { ...release, released: false, archived: false },
    observedAt: baseline.observedAt,
    actor: structuredClone(SAMPLE_ACTOR),
    storyPointsFieldIds: [],
    issues,
    coverage: {
      pagesRead: 0,
      issueCount: issues.length,
      unknownEstimateCount: issues.filter((i) => i.estimate.unknown.length > 0).length,
      unknownLinkCount: 0,
      linksUnknownIssueCount: 0,
    },
  };
}

export function sampleReleaseList(): ReleaseListResult {
  const { baseline } = atlasProviderView();
  return {
    state: 'listed',
    mode: 'sample',
    projectKey: baseline.projectKey,
    projectName: baseline.projectName,
    actor: structuredClone(SAMPLE_ACTOR),
    releases: [
      { ...baseline.sourceRelease, released: false, archived: false },
      { ...baseline.laterRelease, released: false, archived: false },
    ],
  };
}

export function sampleImportResult(versionId: string): ReleaseImportResult {
  const data = sampleReleaseImport();
  if (versionId !== data.release.id) {
    // Only the launch release has sample issues; any other id is an honest failure.
    return { state: 'failed', httpStatus: null, message: `Sample data has no issues for release ${versionId}` };
  }
  return { state: 'imported', data };
}
