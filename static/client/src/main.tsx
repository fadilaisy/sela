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
import { App } from './App.tsx';
import { createPortalForPage } from './data.ts';

const root = createRoot(document.getElementById('root')!);

void createPortalForPage(window.location.search).then((portal) => {
  root.render(
    <StrictMode>
      <App portal={portal} />
    </StrictMode>,
  );
});
