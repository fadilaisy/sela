import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JiraReadPort } from '../../../src/release/types.ts';
import { createBridgeClient } from '../../ui/data/bridge-client.ts';
import { handleImportRelease, handleListReleases, type ForgeContext } from '../../../src/release/handlers.ts';
import { createSampleClient } from '../../ui/data/sample-client.ts';
import { App } from './App.tsx';
import { ReleaseImport, type ImportInvoke } from './screens/ReleaseImport.tsx';

const PAGE_CTX: ForgeContext = { accountId: 'runtime-user', cloudId: 'site-1', extension: { type: 'jira:projectPage', project: { key: 'SL' } } };
const deps = {
  livePort: () => {
    throw new Error('live Jira must not be read in this test');
  },
};

/** The real resolver handlers, reached the way the bridge would reach them. */
const serverInvoke: ImportInvoke = async (key, payload) => {
  if (key === 'provider.listReleases') return handleListReleases(payload, PAGE_CTX, deps);
  if (key === 'provider.importRelease') return handleImportRelease(payload, PAGE_CTX, deps);
  throw new Error(`unexpected ${key}`);
};

describe('release import inside the Sela provider page', () => {
  it('is not offered outside Forge, where there is no resolver', async () => {
    render(<App client={createSampleClient({ scenario: 'empty' })} />);
    await screen.findByRole('heading', { name: 'No change requests yet' });
    expect(screen.queryByRole('button', { name: 'Import a release' })).toBeNull();
  });

  it('opens from the empty state, imports a sample release and goes back', async () => {
    const user = userEvent.setup();
    render(<App client={createSampleClient({ scenario: 'empty' })} importInvoke={serverInvoke} />);
    await user.click(await screen.findByRole('button', { name: 'Import a release' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Import a release' })).toBeTruthy();

    // Live mode reaches the (throwing) live port and shows a failure, never a list.
    await screen.findByText('Import failed');
    await user.click(screen.getByRole('button', { name: 'Switch to sample data' }));

    const select = (await screen.findByLabelText('Release')) as HTMLSelectElement;
    const importButton = screen.getByRole('button', { name: 'Import release' }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);
    await user.selectOptions(select, select.options[1].value);
    await user.click(importButton);

    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(1);
    expect(screen.getByRole('heading', { name: /^Imported / })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'No change requests yet' });
  });

  it('is in the header of the request overview', async () => {
    render(<App client={createSampleClient()} importInvoke={serverInvoke} />);
    await screen.findByRole('heading', { level: 1, name: 'Change requests' });
    expect(screen.getByRole('button', { name: 'Import release' })).toBeTruthy();
  });

  it('shows a denial with its reason and no release list', async () => {
    const user = userEvent.setup();
    const denied: ImportInvoke = async () => ({ state: 'denied', reason: 'not_provider', httpStatus: null, message: 'not a provider' });
    render(<App client={createSampleClient({ scenario: 'empty' })} importInvoke={denied} />);
    await user.click(await screen.findByRole('button', { name: 'Import a release' }));
    await screen.findByText('Access denied');
    expect(screen.getByText(/not a Sela provider for this project/)).toBeTruthy();
    expect(screen.queryByLabelText('Release')).toBeNull();
  });

  it('lets a Browse-only member reach the import denial and isolated sample, without reading Jira releases', async () => {
    const user = userEvent.setup();
    const getProjectVersions = vi.fn(async () => { throw new Error('unauthorized release read'); });
    const getVersion = vi.fn(async () => { throw new Error('unauthorized version read'); });
    const getFields = vi.fn(async () => { throw new Error('unauthorized field read'); });
    const searchJql = vi.fn(async () => { throw new Error('unauthorized issue read'); });
    const getMyPermissions = vi.fn(async () => ({
      status: 200,
      body: { permissions: {
        BROWSE_PROJECTS: { havePermission: true },
        ADMINISTER_PROJECTS: { havePermission: false },
      } },
    }));
    const port: JiraReadPort = {
      getProject: async () => ({ status: 200, body: { id: '10001', key: 'SL', name: 'Private project' } }),
      getMyPermissions, getProjectVersions, getVersion, getFields, searchJql,
    };
    const livePort = vi.fn(() => port);
    const invoke: ImportInvoke = (key, payload) => {
      if (key === 'provider.listReleases') return handleListReleases(payload, PAGE_CTX, { livePort });
      if (key === 'provider.importRelease') return handleImportRelease(payload, PAGE_CTX, { livePort });
      throw new Error('Unexpected operation');
    };
    const workspaceInvoke = vi.fn(async () => { throw new Error('no fake request should be loaded'); });
    render(<App
      client={createBridgeClient({ requestId: null, invoke: workspaceInvoke })}
      bootstrapFailure={{ status: 'denied', message: 'Only project administrators of this project can act as the Sela provider.' }}
      importInvoke={invoke}
    />);
    await screen.findByText('Only project administrators of this project can act as the Sela provider.');
    expect(screen.queryByText('No change requests yet')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Import a release' }));
    await screen.findByText(/reason: not_provider/);
    expect(screen.queryByLabelText('Release')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Check access again' }));
    await screen.findByText(/reason: not_provider/);
    expect(getMyPermissions).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText('Release')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Switch to sample data' }));
    const select = (await screen.findByLabelText('Release')) as HTMLSelectElement;
    await user.selectOptions(select, select.options[1].value);
    await user.click(screen.getByRole('button', { name: 'Import release' }));
    await screen.findByRole('table');
    expect(screen.queryByText('Private project')).toBeNull();
    expect(livePort).toHaveBeenCalledTimes(2);
    expect(getProjectVersions).not.toHaveBeenCalled();
    expect(getVersion).not.toHaveBeenCalled();
    expect(getFields).not.toHaveBeenCalled();
    expect(searchJql).not.toHaveBeenCalled();
    expect(workspaceInvoke).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Switch to live Jira' }));
    await screen.findByText(/reason: not_provider/);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByLabelText('Release')).toBeNull();
  });

  it('can retry a failed release-list load without leaving the screen', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const invoke: ImportInvoke = async (key, payload) => {
      if (++attempts === 1) throw new Error('temporary network interruption');
      return serverInvoke(key, { ...payload, mode: 'sample' });
    };
    render(<ReleaseImport invoke={invoke} onBack={() => {}} />);
    await screen.findByText('Import failed');
    await user.click(screen.getByRole('button', { name: 'Check access again' }));
    expect(await screen.findByLabelText('Release')).toBeTruthy();
    expect(screen.queryByText('Import failed')).toBeNull();
  });

  it('clears the old import when the selected release changes', async () => {
    const user = userEvent.setup();
    const invoke: ImportInvoke = (key, payload) => serverInvoke(key, { ...payload, mode: 'sample' });
    render(<ReleaseImport invoke={invoke} onBack={() => {}} />);
    const select = (await screen.findByLabelText('Release')) as HTMLSelectElement;
    await user.selectOptions(select, select.options[1].value);
    await user.click(screen.getByRole('button', { name: 'Import release' }));
    expect(await screen.findByRole('table')).toBeTruthy();
    await user.selectOptions(select, '');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('heading', { name: /^Imported / })).toBeNull();
  });
});
