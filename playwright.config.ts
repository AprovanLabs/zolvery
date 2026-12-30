import { defineConfig, devices } from '@playwright/test';

const port = 3799;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
  webServer: {
    command: 'node --max-old-space-size=96 --max-semi-space-size=4 dist/server.mjs',
    url: `http://127.0.0.1:${port}/health`,
    env: {
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: 'test-results/data',
      ORIGIN: `http://127.0.0.1:${port}`,
      ZOLVERY_DEV: '1',
      ZOLVERY_MODERATOR: 'e2e-mod@example.test',
    },
    reuseExistingServer: !process.env.CI,
  },
});
