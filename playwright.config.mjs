// Browser regression tests: synthetic data only, every GitHub call is intercepted (tests/e2e/helpers.mjs).
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  // timezoneId: the app goes by the device's clock, so 20:30 must be evening on a Mac and on GitHub (UTC) alike
  use: { baseURL: 'http://localhost:4173/', timezoneId: 'Asia/Kolkata', trace: 'off', screenshot: 'off', serviceWorkers: 'block' },
  webServer: { command: 'node scripts/serve.mjs 4173', url: 'http://localhost:4173/', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
  ],
});
