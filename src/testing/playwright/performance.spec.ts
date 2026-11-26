import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { login, openFirstGym, SETTER } from './helpers';

// Page load performance (N4.1): every primary page must be usable within 3 seconds.
// Each page is loaded fresh (a full browser navigation, not an in-app link) and timed
// until its main content, including data from Supabase, is on screen. Run it against
// the deployment for meaningful numbers, since the dev server serves unbundled code:
//   BASE_URL=https://climbon-five.vercel.app npx playwright test performance --project=chromium
// Results are also written to report-screenshots/performance.json for the report.

const BUDGET_MS = 3000;
const results: { page: string; loadMs: number; domContentLoadedMs: number; withinBudget: boolean }[] = [];

async function timeLoad(page: Page, name: string, path: string, ready: (page: Page) => Locator) {
  const start = Date.now();
  await page.goto(path);
  await expect(ready(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 10_000 });
  const loadMs = Date.now() - start;

  const domContentLoadedMs = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return Math.round(nav.domContentLoadedEventEnd);
  });

  results.push({ page: name, loadMs, domContentLoadedMs, withinBudget: loadMs <= BUDGET_MS });
  test.info().annotations.push({ type: 'load time', description: `${name}: ${loadMs} ms` });
  expect(loadMs, `${name} took ${loadMs} ms (budget ${BUDGET_MS} ms)`).toBeLessThanOrEqual(BUDGET_MS);
}

test.describe.configure({ mode: 'serial' });

test.describe('Page load performance (N4.1)', () => {
  test.afterAll(() => {
    mkdirSync('report-screenshots', { recursive: true });
    writeFileSync(
      'report-screenshots/performance.json',
      JSON.stringify({ baseURL: test.info().project.use.baseURL, budgetMs: BUDGET_MS, results }, null, 2),
    );
  });

  test('login page', async ({ page }) => {
    await timeLoad(page, 'Login', '/login', (p) => p.getByRole('button', { name: 'Login' }));
  });

  test('climber pages', async ({ page }) => {
    await login(page);
    const gymPath = new URL(await openFirstGym(page)).pathname;

    await timeLoad(page, 'Dashboard', '/', (p) => p.getByText('Total Sends'));
    await timeLoad(page, 'Gym directory', '/gyms', (p) => p.getByRole('main').locator('a[href^="/gyms/"]').first());
    await timeLoad(page, 'Gym overview (routes)', gymPath, (p) =>
      p.getByRole('searchbox', { name: 'Search climbs and walls' }),
    );
    await timeLoad(page, 'Gym map', `${gymPath}/map`, (p) => p.getByRole('main').locator('img').first());
    await timeLoad(page, 'Account settings', '/account', (p) => p.getByText('Profile Bio'));
  });

  test('route setter admin', async ({ page }) => {
    await login(page, SETTER);
    await timeLoad(page, 'Admin dashboard', '/admin', (p) => p.getByRole('row').nth(1));
  });
});
