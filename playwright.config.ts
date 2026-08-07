import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the **production build**, not the dev server.
 *
 * The dev server transforms modules on the fly and serves them unminified, so a
 * bug introduced by the production pipeline — a mangled class name, a
 * tree-shaken side effect, a missing font asset — would never show up. Testing
 * what actually ships is the only version of this test worth having.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],

  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },

  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],

  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
