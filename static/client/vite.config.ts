// Client Custom UI (manifest resource "client-ui" -> static/client/build), shown in
// the JSM portal request detail. base './' because Forge serves the bundle from a
// versioned CDN path.
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('.'),
  base: './',
  plugins: [react()],
  resolve: {
    // src/consent (sample mode only) imports randomUUID from node:crypto.
    alias: { 'node:crypto': here('../ui/shims/node-crypto.ts') },
  },
  build: {
    outDir: 'build',
    emptyOutDir: true,
    modulePreload: { polyfill: false },
  },
  server: {
    port: 5174,
    fs: { allow: [here('../..')] },
  },
});
