// Maps the release import to the shared SCRUM-81 types (CD01) at the boundary.
// Fields the shared IssueSnapshot has no place for (assignee, estimates) stay in
// the ReleaseImport payload; the per-skill split is provider input in CapacityPlan.
import type { IssueSnapshot, ReleaseRef } from '../shared/types.ts';
import type { ReleaseImport } from './types.ts';

export function toReleaseRef(imp: ReleaseImport): ReleaseRef {
  return { id: imp.release.id, name: imp.release.name, releaseDate: imp.release.releaseDate };
}

/**
 * IssueSnapshot has no 'unknown' status category, so an unrecognised status is
 * mapped to 'todo' with access 'unknown', which keeps it visible as unresolved.
 */
export function toIssueSnapshots(imp: ReleaseImport): IssueSnapshot[] {
  return imp.issues.map((i) => ({
    issueKey: i.issueKey,
    summary: i.summary,
    statusCategory: i.status.category === 'unknown' ? 'todo' : i.status.category,
    fixVersionIds: [...i.fixVersionIds],
    dependsOn: [...i.dependsOn],
    access: i.status.category === 'unknown' || !i.linksKnown ? 'unknown' : 'readable',
  }));
}
