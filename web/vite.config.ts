// ABOUTME: Vite config for the explorer: served under the GitHub Pages project path, Chrome target.
// ABOUTME: The Relate engine is copied to public/relate and loaded at runtime, never bundled.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/world-myths-graph/',
  build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0 },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
  server: { port: 5199, strictPort: true },
  preview: { port: 5198, strictPort: true },
});
