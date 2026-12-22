// Fonts are bundled locally: Forge's CSP blocks external font CDNs.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '../../ui/tokens.css';
import '../../ui/primitives.css';
import '../../ui/layout.css';
import './provider.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { chooseDataMode, createBridgeClient, createClientForPage, isInsideForge, type SelaClient } from '../../ui/data/index.ts';
import { SampleResetContext } from '../../ui/primitives/index.ts';
import { App } from './App.tsx';
import type { ImportInvoke } from './screens/ReleaseImport.tsx';

/**
 * Live (inside Forge): open the latest open change request for this project. The
 * first call also binds Sela to this project on the site; a non-provider gets the
 * denied state from the server, never sample data.
 */
async function pageClient(search: string): Promise<SelaClient> {
  if (chooseDataMode(import.meta.env.VITE_SELA_DATA as string | undefined, isInsideForge()) === 'sample') {
    return createClientForPage(search);
  }
  let requestId = new URLSearchParams(search).get('request');
  if (!requestId) {
    const { invoke } = await import('@forge/bridge');
    const r = (await invoke('provider.listRequests', {})) as { ok: boolean; data?: { latest: string | null } };
    requestId = r?.ok ? (r.data?.latest ?? null) : '__not-a-provider__';
  }
  return createBridgeClient({ requestId, seqOp: 'provider.getSeq' });
}

const client = await pageClient(window.location.search);
const shared = client.sample?.shared ? client.sample : null;
// Shared sample (SCRUM-92): a reset in either tab starts both apps again.
shared?.subscribe?.((kind) => {
  if (kind === 'reset') window.location.reload();
});
const reset = shared?.reset
  ? () => {
      void shared.reset!().then(() => window.location.reload());
    }
  : null;

// The release import needs the resolver, so it is offered only inside Forge.
const importInvoke: ImportInvoke | undefined = isInsideForge()
  ? async (key, payload) => (await import('@forge/bridge')).invoke(key, payload)
  : undefined;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SampleResetContext.Provider value={reset}>
      <App client={client} importInvoke={importInvoke} />
    </SampleResetContext.Provider>
  </StrictMode>,
);
