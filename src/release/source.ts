// Picks the release source for a mode (SRS §01, T8). Sample mode never calls
// the live port factory, so no sample path can reach Jira. Like writerFor() in
// src/shared/sample-mode.ts, the choice is made once, from the request mode.
import type { DataMode } from '../shared/types.ts';
import { importLiveRelease, listLiveReleases } from './live.ts';
import { sampleImportResult, sampleReleaseList } from './sample.ts';
import type { JiraReadPort, LiveContext, ReleaseImportResult, ReleaseListResult } from './types.ts';

export interface ReleaseSource {
  readonly mode: DataMode;
  listReleases(): Promise<ReleaseListResult>;
  importRelease(versionId: string): Promise<ReleaseImportResult>;
}

export function releaseSourceFor(mode: DataMode, ctx: LiveContext, livePort: () => JiraReadPort): ReleaseSource {
  if (mode === 'sample') {
    return {
      mode,
      listReleases: async () => sampleReleaseList(),
      importRelease: async (versionId) => sampleImportResult(versionId),
    };
  }
  if (mode !== 'live') throw new Error(`Unknown mode ${String(mode)}`);
  const port = livePort();
  return {
    mode,
    listReleases: () => listLiveReleases(port, ctx),
    importRelease: (versionId) => importLiveRelease(port, ctx, versionId),
  };
}

/** Reads the mode from a caller payload. Anything but the two exact values is rejected. */
export function parseMode(value: unknown): DataMode | null {
  return value === 'sample' || value === 'live' ? value : null;
}
