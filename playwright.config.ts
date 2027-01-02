import { defineConfig, devices } from '@playwright/test';
import { returningPlayers } from './e2e/returning';

const port = 3799;
// `pnpm e2e:sound` tries sound in the other browser engines too.
const engines = !!process.env.ZOLVERY_E2E_ENGINES;

// Workers load this file too, before they launch a browser.
returningPlayers();

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // CI runners have four cores, and many tests spend their time waiting on bots.
  workers: process.env.CI ? 4 : undefined,
  // One retry absorbs a rare flake, which would otherwise cost a whole rerun.
  // The report still lists the test as flaky.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // A service worker would answer before `page.route` mocks. e2e/mobile.spec.ts allows it.
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    serviceWorkers: 'block',
  },
  projects: engines
    ? [
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        { name: 'iphone', use: { ...devices['iPhone 13'] }, grep: /@phone/ },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
      ]
    : [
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
      PRIVACY_CONTACT: 'privacy@example.test',
      ZOLVERY_MODERATOR: 'e2e-mod@example.test',
      // Tests never spend money on a real model. e2e/assist.spec.ts starts its own server with AI help.
      ZOLVERY_AI_FAKE: '',
      OPENROUTER_API_KEY: '',
      ZOLVERY_AI_PAID_KEY: '',
      ZOLVERY_SCREENING_KEY: '',
      ZOLVERY_GENERATE_BUDGET: '',
      // e2e/billing-server.ts starts its own server with paid plans.
      ZOLVERY_FLAGS: '',
      POSTHOG_SECRET_KEY: '',
      POSTHOG_PROJECT_TOKEN: '',
      ZOLVERY_ANALYTICS: '',
      ZOLVERY_TELEMETRY: '',
      ZOLVERY_VOICE_KEY: '',
      ZOLVERY_VOICE_URL: '',
      STRIPE_SECRET_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
      STRIPE_PRICES: '',
    },
    reuseExistingServer: !process.env.CI,
  },
});
