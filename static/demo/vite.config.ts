// Demo dev server (SCRUM-92): the provider and client apps on ONE origin, so both
// share one sample through localStorage and BroadcastChannel (ui/data/shared-sample.ts).
//   npm run dev:demo  ->  http://localhost:5175/provider/  and  http://localhost:5175/client/
// The sample "today" defaults to 2026-12-18 so the Dec 18 free forecast is the current
// day; ?today=YYYY-MM-DD moves it, ?reset=1 starts the sample again. Dev only: the
// Forge builds keep their own configs (provider/ and client/vite.config.ts).
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** "/" and "/provider" without the slash lead to the app pages. */
function demoRoutes(): Plugin {
  return {
    name: 'sela-demo-routes',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '/').split('?')[0];
        const query = (req.url ?? '').slice(path.length);
        const to = path === '/' ? '/demo/' : path === '/provider' || path === '/client' ? `${path}/` : null;
        if (!to) return next();
        res.statusCode = 302;
        res.setHeader('Location', `${to}${query}`);
        res.end();
      });
    },
  };
}

export default defineConfig({
  root: here('..'),
  appType: 'mpa',
  plugins: [react(), demoRoutes()],
  define: {
    'import.meta.env.VITE_SELA_DATA': JSON.stringify('sample'),
    'import.meta.env.VITE_SELA_SAMPLE_TODAY': JSON.stringify(process.env.VITE_SELA_SAMPLE_TODAY ?? '2026-12-18'),
  },
  resolve: {
    alias: { 'node:crypto': here('../ui/shims/node-crypto.ts') },
  },
  server: {
    port: 5175,
    strictPort: true,
    fs: { allow: [here('../..')] },
  },
});
