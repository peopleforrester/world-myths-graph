// ABOUTME: Playwright config: builds the site and serves it with vite preview, then drives it in Chrome.
// ABOUTME: Chrome only, because Relate's WebAssembly build is verified in Chrome and nowhere else.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 60_000 },
  // On GitHub Actions each failure is also an annotation, which the public check-run API serves without sign-in.
  reporter: process.env.GITHUB_ACTIONS ? [['list'], ['github']] : [['list']],
  outputDir: '../tmp/playwright',
  use: { baseURL: 'http://localhost:5198/world-myths-graph/', trace: 'retain-on-failure' },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } } }],
  webServer: {
    command: 'npm run build && npx vite preview',
    url: 'http://localhost:5198/world-myths-graph/',
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
