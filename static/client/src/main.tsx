// Fonts are bundled locally: Forge's CSP blocks external font CDNs.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '../../ui/tokens.css';
import '../../ui/primitives.css';
import '../../ui/layout.css';
import './client.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SampleResetContext } from '../../ui/primitives/index.ts';
import { App } from './App.tsx';
import { createPortalForPage } from './data.ts';

const root = createRoot(document.getElementById('root')!);

void createPortalForPage(window.location.search).then((portal) => {
  const shared = portal.sample?.shared ? portal.sample : null;
  // Shared sample (SCRUM-92): a reset in either tab starts both apps again.
  shared?.subscribe?.((kind) => {
    if (kind === 'reset') window.location.reload();
  });
  const reset = shared?.reset
    ? () => {
        void shared.reset!().then(() => window.location.reload());
      }
    : null;
  root.render(
    <StrictMode>
      <SampleResetContext.Provider value={reset}>
        <App portal={portal} />
      </SampleResetContext.Provider>
    </StrictMode>,
  );
});
