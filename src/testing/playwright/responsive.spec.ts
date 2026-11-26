import { test, expect, type Page } from '@playwright/test';
import { login, openFirstGym, SETTER } from './helpers';

// Front-end functional testing across device sizes (N4.2, Week 11).
// Runs under every project in playwright.config.ts (desktop, tablet, two phones).
// Each check fails if a page scrolls sideways, which is the usual sign of a layout
// that does not fit the screen, and saves a full-page screenshot per device to
// report-screenshots/responsive/<project>/ for the testing report (outside
// test-results/, which Playwright wipes on every run).

async function expectNoHorizontalOverflow(page: Page) {
  // Compare against the device's own width, not window.innerWidth: mobile browsers
  // widen the layout viewport to fit content that overflows, so innerWidth grows
  // along with the overflow and the comparison would always pass.
  const deviceWidth = page.viewportSize()!.width;
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, `page is ${scrollWidth}px wide on a ${deviceWidth}px screen`).toBeLessThanOrEqual(
    deviceWidth + 1,
  );
  // The app shell's <main> scrolls on its own, so content that is too wide scrolls
  // sideways inside it instead of widening the page. Check it separately.
  const main = page.locator('main');
  if ((await main.count()) > 0) {
    const overflow = await main.first().evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, `<main> content overflows by ${overflow}px on a ${deviceWidth}px screen`).toBeLessThanOrEqual(1);
  }
}

async function snapshot(page: Page, name: string) {
  await expect(page.getByText('Loading…')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: `report-screenshots/responsive/${test.info().project.name}/${name}.png`,
    fullPage: true,
  });
}

test.describe('Responsive layout — public pages', () => {
  for (const [path, name] of [
    ['/login', 'login'],
    ['/register', 'register'],
    ['/forgot-password', 'forgot-password'],
    ['/this-page-does-not-exist', 'not-found'],
  ] as const) {
    test(`${path} fits the screen`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('button').first()).toBeVisible();
      await snapshot(page, name);
    });
  }
});

test.describe('Responsive layout — climber pages', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('dashboard fits the screen and the main navigation is visible', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link', { name: /Dashboard/ })).toBeVisible();
    await snapshot(page, 'dashboard');
  });

  test('gym picker fits the screen', async ({ page }) => {
    await page.goto('/gyms');
    await expect(page.getByRole('main').locator('a[href^="/gyms/"]').first()).toBeVisible();
    await snapshot(page, 'gym-picker');
  });

  test('gym overview (walls and list views) fits the screen', async ({ page }) => {
    await openFirstGym(page);
    await page.getByRole('button', { name: 'Walls', exact: true }).click();
    await snapshot(page, 'gym-overview-walls');
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await snapshot(page, 'gym-overview-list');
  });

  test('route detail fits the screen', async ({ page }) => {
    await openFirstGym(page);
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await page.getByRole('list', { name: 'Climbs' }).getByRole('button').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await snapshot(page, 'route-detail');
  });

  test('gym map fits the screen', async ({ page }) => {
    const gymUrl = await openFirstGym(page);
    await page.goto(`${new URL(gymUrl).pathname}/map`);
    await snapshot(page, 'gym-map');
  });

  test('account settings fits the screen', async ({ page }) => {
    await page.goto('/account');
    await expect(page.getByRole('main').locator('h1, h2').first()).toBeVisible();
    await snapshot(page, 'account-settings');
  });
});

test.describe('Responsive layout — route setter admin', () => {
  test('admin dashboard fits the screen', async ({ page }) => {
    await login(page, SETTER);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Route Setter admin' })).toBeVisible();
    await snapshot(page, 'admin-dashboard');
  });
});
