// SCRUM-91 release import page (UI Kit). Minimal provider page for the live
// read and the permission denial; Zahran's provider UI (static/provider) is
// separate and untouched. Plain .jsx so `tsc` (src/**/*.ts) does not check it;
// Forge bundles it.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const DENIAL_TEXT = {
  unauthenticated: 'Jira did not accept your sign-in for this read.',
  wrong_module: 'Release import is only available from the Sela project page.',
  not_provider: 'Your account is not a Sela provider for this project (it needs Administer Projects here).',
  project_not_visible: 'This project is hidden from your account.',
  no_browse_permission: 'Your account does not have Browse Projects in this project.',
  release_not_visible: 'This release is hidden from your account.',
  release_not_in_project: 'This release belongs to another project.',
};

const hours = (h) => (h === null ? <Lozenge appearance="moved">Unknown</Lozenge> : `${h} h`);
const points = (p) => (p === null ? <Lozenge appearance="moved">Unknown</Lozenge> : String(p));

function Outcome({ result }) {
  if (!result) return null;
  if (result.state === 'denied') {
    return (
      <SectionMessage appearance="error" title="Access denied">
        <Text>{DENIAL_TEXT[result.reason] ?? result.message}</Text>
        <Text>
          Jira status: {result.httpStatus ?? 'none'} · reason: {result.reason}
        </Text>
      </SectionMessage>
    );
  }
  if (result.state === 'failed') {
    return (
      <SectionMessage appearance="warning" title="Import failed">
        <Text>{result.message}</Text>
      </SectionMessage>
    );
  }
  return null;
}

function IssueTable({ data }) {
  const head = {
    cells: ['Key', 'Summary', 'Status', 'Assignee', 'Original', 'Remaining', 'Points', 'Depends on', 'Links'].map(
      (content, i) => ({ key: `h${i}`, content }),
    ),
  };
  const rows = data.issues.map((i) => ({
    key: i.issueKey,
    cells: [
      i.issueKey,
      i.summary,
      i.status.name,
      i.assignee ? i.assignee.displayName : 'Unassigned',
      hours(i.estimate.originalHours),
      hours(i.estimate.remainingHours),
      points(i.estimate.storyPoints),
      i.dependsOn.join(', ') || '—',
      i.linksKnown ? (
        `${i.links.length} (${i.links.filter((l) => l.access === 'unknown').length} unknown)`
      ) : (
        <Lozenge appearance="moved">Unknown</Lozenge>
      ),
    ].map((content, n) => ({ key: `${i.issueKey}-${n}`, content })),
  }));
  return <DynamicTable head={head} rows={rows} emptyView="This release has no issues." />;
}

function App() {
  const [mode, setMode] = useState('live');
  const [list, setList] = useState(null);
  const [versionId, setVersionId] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  // A rejected invoke is shown as a failure, never left as stale success on screen.
  const asFailure = (e) => ({ state: 'failed', httpStatus: null, message: `Sela could not reach its resolver: ${e?.message ?? e}` });

  const loadReleases = async (m) => {
    setBusy(true);
    setResult(null);
    setList(null);
    setVersionId(null);
    try {
      setList(await invoke('provider.listReleases', { mode: m }));
    } catch (e) {
      setList(asFailure(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    loadReleases(mode);
  }, [mode]);

  const runImport = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await invoke('provider.importRelease', { mode, versionId }));
    } catch (e) {
      setResult(asFailure(e));
    } finally {
      setBusy(false);
    }
  };

  // After a denied or failed import, hide the earlier release list and permissions too.
  const importBlocked = result && result.state !== 'imported';
  const listed = list && list.state === 'listed' && !importBlocked;
  const options = listed ? list.releases.map((r) => ({ label: r.released ? `${r.name} (released)` : r.name, value: r.id })) : [];
  const data = result && result.state === 'imported' ? result.data : null;

  return (
    <Stack space="space.200">
      <Heading size="medium">Sela · Import a release</Heading>
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={mode === 'sample' ? 'new' : 'success'}>{mode === 'sample' ? 'Sample data' : 'Live Jira'}</Lozenge>
        <Button onClick={() => setMode(mode === 'sample' ? 'live' : 'sample')} isDisabled={busy}>
          {mode === 'sample' ? 'Switch to live Jira' : 'Switch to sample data'}
        </Button>
      </Inline>
      {mode === 'sample' && <Text>Sample mode reads the Atlas fixture only. It never calls or writes to Jira.</Text>}

      {busy && <Spinner label="Loading" />}
      <Outcome result={list && list.state !== 'listed' ? list : null} />

      {listed && (
        <Stack space="space.100">
          <Text>
            Project <Strong>{list.projectName}</Strong> · Browse Projects:{' '}
            {String(list.actor.permissions.BROWSE_PROJECTS)} · Edit issues: {String(list.actor.permissions.EDIT_ISSUES)} ·
            Schedule issues: {String(list.actor.permissions.SCHEDULE_ISSUES)}
          </Text>
          <Select
            options={options}
            placeholder="Choose one release"
            onChange={(opt) => setVersionId(opt ? opt.value : null)}
          />
          <Button appearance="primary" onClick={runImport} isDisabled={busy || !versionId}>
            Import release
          </Button>
        </Stack>
      )}

      <Outcome result={result} />
      {importBlocked && (
        <Button onClick={() => loadReleases(mode)} isDisabled={busy}>
          Check access again
        </Button>
      )}
      {data && (
        <Stack space="space.100">
          <SectionMessage appearance="success" title={`Imported ${data.release.name}`}>
            <Text>
              {data.coverage.issueCount} issues from {data.coverage.pagesRead} page(s) · {data.coverage.unknownEstimateCount}{' '}
              with unknown estimates · {data.coverage.unknownLinkCount} links outside this release ·{' '}
              {data.coverage.linksUnknownIssueCount} issues with unknown links · read {data.observedAt}
            </Text>
          </SectionMessage>
          <IssueTable data={data} />
        </Stack>
      )}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
