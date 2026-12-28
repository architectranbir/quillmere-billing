import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { ...devices['Desktop Chrome'], baseURL: process.env.WEB_URL ?? 'http://localhost:5080', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
});
