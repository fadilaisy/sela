// SCRUM-91 release import, inside the Sela provider page (Forge allows one
// jira:projectPage per app). Calls provider.listReleases / provider.importRelease
// on the resolver; the server takes the project and account from the Forge
// context and checks the provider role (N1) before any release data is read.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ReleaseReadiness } from './ReleaseReadiness.tsx';
import type { DataMode } from '../../../../src/shared/types.ts';
import type { Denied, Failed, ImportedIssue, ReleaseImportResult, ReleaseListResult } from '../../../../src/release/types.ts';
import { Button, Card, Notice, PageFrame } from '../../../ui/primitives/index.ts';

export type ImportInvoke = (functionKey: string, payload: Record<string, unknown>) => Promise<unknown>;

const DENIAL_TEXT: Record<Denied['reason'], string> = {
  unauthenticated: 'Jira did not accept your sign-in for this read.',
  wrong_module: 'Release import is only available from the Sela project page.',
  not_provider: 'Your account is not a Sela provider for this project (it needs Administer Projects here).',
  project_not_visible: 'This project is hidden from your account.',
  no_browse_permission: 'Your account does not have Browse Projects in this project.',
  release_not_visible: 'This release is hidden from your account.',
  release_not_in_project: 'This release belongs to another project.',
};

// A rejected invoke is shown as a failure, never left as stale success on screen.
const asFailure = (e: unknown): Failed => ({
  state: 'failed',
  httpStatus: null,
  message: `Sela could not reach its resolver: ${e instanceof Error ? e.message : String(e)}`,
});

function Outcome({ result }: { result: Denied | Failed | null }) {
  if (!result) return null;
  if (result.state === 'denied') {
    return (
      <Notice tone="danger" title="Access denied" live>
        {DENIAL_TEXT[result.reason] ?? result.message} Jira status: {result.httpStatus ?? 'none'} · reason: {result.reason}
      </Notice>
    );
  }
  return (
    <Notice tone="warning" title="Import failed" live>
      {result.message}
    </Notice>
  );
}

const UNKNOWN = <span className="sela-pill sela-pill--warning">Unknown</span>;
const hours = (h: number | null) => (h === null ? UNKNOWN : `${h} h`);

function IssueTable({ issues }: { issues: ImportedIssue[] }) {
  if (!issues.length) return <p className="sela-muted">This release has no issues.</p>;
  return (
    <div className="sela-import__scroll">
      <table className="sela-import__table">
        <thead>
          <tr>
            {['Key', 'Summary', 'Status', 'Assignee', 'Original', 'Remaining', 'Points', 'Depends on', 'Links'].map((h) => (
              <th key={h} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => (
            <tr key={i.issueKey}>
              <td className="sela-num">{i.issueKey}</td>
              <td>{i.summary}</td>
              <td>{i.status.name}</td>
              <td>{i.assignee ? i.assignee.displayName : 'Unassigned'}</td>
              <td className="sela-tnum">{hours(i.estimate.originalHours)}</td>
              <td className="sela-tnum">{hours(i.estimate.remainingHours)}</td>
              <td className="sela-tnum">{i.estimate.storyPoints === null ? UNKNOWN : String(i.estimate.storyPoints)}</td>
              <td>{i.dependsOn.join(', ') || '—'}</td>
              <td>
                {i.linksKnown ? `${i.links.length} (${i.links.filter((l) => l.access === 'unknown').length} unknown)` : UNKNOWN}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface ReleaseImportProps {
  invoke: ImportInvoke;
  onBack: () => void;
  /** Label of the back button; differs when there is no request to go back to. */
  backLabel?: string;
}

export function ReleaseImport({ invoke, onBack, backLabel = 'Back to change requests' }: ReleaseImportProps) {
  const [mode, setMode] = useState<DataMode>('live');
  const [list, setList] = useState<ReleaseListResult | null>(null);
  const [versionId, setVersionId] = useState('');
  const [result, setResult] = useState<ReleaseImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const selectId = useId();
  // Drops answers from a load the user has already replaced (mode switch, retry).
  const seq = useRef(0);

  const loadReleases = useCallback(
    async (m: DataMode) => {
      const mine = ++seq.current;
      setBusy(true);
      setResult(null);
      setList(null);
      setVersionId('');
      let next: ReleaseListResult;
      try {
        next = (await invoke('provider.listReleases', { mode: m })) as ReleaseListResult;
      } catch (e) {
        next = asFailure(e);
      }
      if (mine !== seq.current) return;
      setList(next);
      setBusy(false);
    },
    [invoke],
  );

  useEffect(() => {
    void loadReleases(mode);
  }, [mode, loadReleases]);

  const runImport = async () => {
    const mine = ++seq.current;
    setBusy(true);
    setResult(null);
    let next: ReleaseImportResult;
    try {
      next = (await invoke('provider.importRelease', { mode, versionId })) as ReleaseImportResult;
    } catch (e) {
      next = asFailure(e);
    }
    if (mine !== seq.current) return;
    setResult(next);
    setBusy(false);
  };

  // After a denied or failed import, hide the earlier release list and permissions too.
  const importBlocked = result !== null && result.state !== 'imported';
  const listBlocked = list !== null && list.state !== 'listed';
  const listed = list?.state === 'listed' && !importBlocked ? list : null;
  const data = result?.state === 'imported' ? result.data : null;
  const sample = mode === 'sample';

  return (
    <PageFrame
      stage="request"
      breadcrumb="Sela / Import a release"
      title="Import a release"
      sub={sample ? 'Sample mode reads the Atlas fixture only. It never calls or writes to Jira.' : 'Reads one release from Jira as you.'}
      sample={sample}
      busy={busy}
      actions={
        <>
          <Button onClick={() => setMode(sample ? 'live' : 'sample')} disabled={busy}>
            {sample ? 'Switch to live Jira' : 'Switch to sample data'}
          </Button>
          <Button variant="quiet" onClick={onBack}>{backLabel}</Button>
        </>
      }
    >
      <div className="sela-stack">
        {busy && <p className="sela-muted" role="status">Loading…</p>}
        <Outcome result={list && list.state !== 'listed' ? list : null} />

        {listed && (
          <Card title={listed.projectName} meta={sample ? 'Sample data' : 'Live Jira'}>
            <div className="sela-stack sela-stack--tight">
              <span className="sela-muted">
                Browse Projects: {String(listed.actor.permissions.BROWSE_PROJECTS)} · Edit issues:{' '}
                {String(listed.actor.permissions.EDIT_ISSUES)} · Schedule issues: {String(listed.actor.permissions.SCHEDULE_ISSUES)}
              </span>
              <label htmlFor={selectId} className="sela-card__title">Release</label>
              <select
                id={selectId}
                className="sela-import__select"
                value={versionId}
                onChange={(e) => {
                  setVersionId(e.target.value);
                  setResult(null);
                }}
                disabled={busy}
              >
                <option value="">Choose one release</option>
                {listed.releases.map((r) => (
                  <option key={r.id} value={r.id}>{r.released ? `${r.name} (released)` : r.name}</option>
                ))}
              </select>
              <div className="sela-actions">
                <Button variant="primary" onClick={() => void runImport()} disabled={busy || !versionId}>
                  Import release
                </Button>
              </div>
            </div>
          </Card>
        )}

        <Outcome result={result && result.state !== 'imported' ? result : null} />
        {(listBlocked || importBlocked) && (
          <div className="sela-actions">
            <Button onClick={() => void loadReleases(mode)} disabled={busy}>Check access again</Button>
          </div>
        )}

        {data && <ReleaseReadiness key={data.observedAt} data={data} invoke={invoke} />}
        {data && (
          <Card title={`Imported ${data.release.name}`} flush>
            <Notice tone="success">
              {data.coverage.issueCount} issues from {data.coverage.pagesRead} page(s) · {data.coverage.unknownEstimateCount} with unknown
              estimates · {data.coverage.unknownLinkCount} links outside this release · {data.coverage.linksUnknownIssueCount} issues with
              unknown links · read {data.observedAt}
            </Notice>
            <IssueTable issues={data.issues} />
          </Card>
        )}
      </div>
    </PageFrame>
  );
}
