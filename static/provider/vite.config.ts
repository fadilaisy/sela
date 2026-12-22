// Provider Custom UI (manifest resource "provider-ui" -> static/provider/build).
// base './' because Forge serves the bundle from a versioned CDN path.
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('.'),
  base: './',
  plugins: [react()],
  resolve: {
    // src/consent imports randomUUID from node:crypto; the browser has crypto.randomUUID.
    alias: { 'node:crypto': here('../ui/shims/node-crypto.ts') },
  },
  build: {
    outDir: 'build',
    emptyOutDir: true,
    // Forge CSP: everything local, no inline module preload polyfill needed.
    modulePreload: { polyfill: false },
    // main.tsx awaits the live request lookup at the top level.
    target: 'es2022',
  },
  server: {
    fs: { allow: [here('../..')] },
  },
});
