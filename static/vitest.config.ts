// UI tests for the Forge Custom UIs (static/ui shared code, static/provider and static/client apps).
// The shared src/ modules run unchanged; node:crypto is real under Node.
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['ui/**/*.test.{ts,tsx}', 'provider/src/**/*.test.{ts,tsx}', 'client/src/**/*.test.{ts,tsx}'],
    setupFiles: ['ui/test/setup.ts'],
    css: false,
  },
});
