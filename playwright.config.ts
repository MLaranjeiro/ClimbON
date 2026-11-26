import { defineConfig, devices } from '@playwright/test';
import { config } from 'dotenv';

config({ path: '.env.test.local', quiet: true });

// Set BASE_URL (e.g. the Vercel deployment) to run the suite against a deployed build
// instead of the local dev server.
const baseURL = process.env.BASE_URL ?? 'http://localhost:5175';

export default defineConfig({
  testDir: './src/testing/playwright',
  fullyParallel: true,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on',
    // Fail a stuck click or fill after 15s instead of waiting for the whole test timeout
    actionTimeout: 15_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Device-size projects for the responsive suite (N4.2). Phones and tablets are
    // emulated in Chromium (viewport, touch, device pixel ratio, user agent), so no
    // extra browsers need installing. Only responsive.spec.ts runs under them.
    {
      name: 'tablet-ipad',
      testMatch: /responsive\.spec\.ts/,
      use: { ...devices['iPad (gen 7)'], browserName: 'chromium' },
    },
    { name: 'mobile-pixel-7', testMatch: /responsive\.spec\.ts/, use: { ...devices['Pixel 7'] } },
    {
      name: 'mobile-iphone-se',
      testMatch: /responsive\.spec\.ts/,
      use: { ...devices['iPhone SE'], browserName: 'chromium' },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run dev -- --port 5175 --strictPort',
        url: 'http://localhost:5175',
        reuseExistingServer: !process.env.CI,
        timeout: 30000,
      },
});
