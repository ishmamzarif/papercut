import { defineConfig, devices } from '@playwright/test'

// Runs against the production build, served the way GitHub Pages serves it.
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // GitHub's machines are slow and shared: one hiccup is reported as flaky, two failures stop the publishing.
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4174/papercut/', viewport: { width: 1360, height: 860 }, actionTimeout: 15_000, trace: 'retain-on-failure' },
  webServer: { command: 'node scripts/serve.mjs 4174', url: 'http://127.0.0.1:4174/papercut/', reuseExistingServer: false },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 860 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1360, height: 860 } } },
  ],
})
