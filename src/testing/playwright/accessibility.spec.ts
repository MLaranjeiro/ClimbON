import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { login, openAdmin, openFirstGym } from './helpers';

// Accessibility testing for search UI and navigation (N3). Each scan runs axe-core's
// WCAG 2.1 A + AA rule set, which includes 1.4.3 Contrast (Minimum) and the name/role/
// value rules that make state available without relying on colour (1.4.1).

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

// N3.1 also names 1.4.6 Contrast (Enhanced), the AAA level: 7:1 for normal text and
// 4.5:1 for large text. axe-core ships this as a separate rule that is off by default,
// so it is run explicitly alongside the AA rule set on every scan.
const ENHANCED_CONTRAST_RULE = 'color-contrast-enhanced';

async function expectNoViolations(page: Page) {
  const aa = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const aaa = await new AxeBuilder({ page }).withRules([ENHANCED_CONTRAST_RULE]).analyze();
  const summary = [...aa.violations, ...aaa.violations].map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    // Contrast failures also report the colours and ratio, so the fix is obvious from the output
    nodes: v.nodes.map((n) => {
      const data = n.any[0]?.data as { fgColor?: string; bgColor?: string; contrastRatio?: number } | undefined;
      const target = n.target.join(' ');
      return data?.fgColor ? `${target} (${data.fgColor} on ${data.bgColor}, ${data.contrastRatio}:1)` : target;
    }),
  }));
  expect(summary).toEqual([]);
}

test.describe('Accessibility — public pages', () => {
  for (const path of ['/login', '/register', '/forgot-password', '/reset-password']) {
    test(`${path} has no WCAG 2.1 AA or AAA contrast violations`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('link').first()).toBeVisible();
      await expectNoViolations(page);
    });
  }
});

test.describe('Accessibility — search UI (F7) and navigation', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('dashboard and main navigation', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Gyms', exact: true })).toBeVisible();
    await expectNoViolations(page);
  });

  test('gym picker search, including the no-results state', async ({ page }) => {
    await page.goto('/gyms');
    const search = page.getByRole('searchbox', { name: 'Search gyms by name or location' });
    await expect(search).toBeVisible();
    await expectNoViolations(page);

    await search.fill('zzzz-no-such-gym');
    await expect(page.getByText(/No gyms match/)).toBeVisible();
    await expectNoViolations(page);
  });

  test('gym overview wall directory', async ({ page }) => {
    await openFirstGym(page);
    await expectNoViolations(page);
  });

  test('filters panel open with an active grade filter', async ({ page }) => {
    await openFirstGym(page);
    await page.getByRole('button', { name: 'Filters' }).click();
    const panel = page.getByRole('region', { name: 'Route filters' });
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'V3', exact: true }).click();
    await expectNoViolations(page);
  });

  test('route list view with sort controls', async ({ page }) => {
    await openFirstGym(page);
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByLabel('Sort by')).toBeVisible();
    await expectNoViolations(page);
  });

  test('route detail modal and log climb form opened from the list', async ({ page }) => {
    await openFirstGym(page);
    await page.getByRole('button', { name: 'List', exact: true }).click();
    const firstRoute = page.getByRole('list', { name: 'Climbs' }).getByRole('button').first();
    await expect(firstRoute).toBeVisible();
    await firstRoute.click();
    const dialog = page.getByRole('dialog', { name: 'Route details' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Loading…')).toHaveCount(0);
    await expectNoViolations(page);

    await dialog.getByRole('button', { name: /^Log (Climb|Again)$/ }).click();
    await expect(dialog.getByRole('heading', { name: 'Log Climb' })).toBeVisible();
    await expectNoViolations(page);
  });
});

test.describe('Accessibility — other climber pages', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('gym map', async ({ page }) => {
    const gymUrl = await openFirstGym(page);
    await page.goto(`${gymUrl}/map`);
    await expect(page.getByRole('heading', { name: /Gym Map$/ })).toBeVisible();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await expectNoViolations(page);
  });

  test('gym about page', async ({ page }) => {
    const gymUrl = await openFirstGym(page);
    await page.goto(`${gymUrl}/about`);
    await expect(page.getByRole('heading', { name: /^About / })).toBeVisible();
    await expectNoViolations(page);
  });

  test('wall section carousel opened from the wall directory', async ({ page }) => {
    await openFirstGym(page);
    // Wall cards are buttons whose name comes from the wall's heading
    await page.getByRole('main').locator('button:has(h2)').first().click();
    const dialog = page.getByRole('dialog', { name: 'Route details' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Loading…')).toHaveCount(0);
    await expectNoViolations(page);
  });

  test('full route detail page', async ({ page }) => {
    // The page is normally reached from a climber's history, which the test account may
    // not have, so take a route id from the gym's own routes request instead.
    const routesResponse = page.waitForResponse(
      (res) => res.url().includes('/rest/v1/routes') && res.request().method() === 'GET' && res.ok(),
    );
    const gymUrl = await openFirstGym(page);
    const routes = (await (await routesResponse).json()) as { id: number }[];
    expect(routes.length).toBeGreaterThan(0);
    await page.goto(`${gymUrl}/climbs/${routes[0].id}`);
    await expect(page.getByRole('heading', { name: 'Beta' })).toBeVisible();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await expectNoViolations(page);
  });

  test('404 page', async ({ page }) => {
    await page.goto('/this-page-does-not-exist');
    await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
    await expectNoViolations(page);
  });
});

test.describe('Accessibility — keyboard and non-colour state (N3.2)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('main navigation is reachable with the keyboard', async ({ page }) => {
    const dashboardLink = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' });
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      if (await dashboardLink.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(dashboardLink).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gyms', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/gyms');
  });

  test('filters can be opened and toggled from the keyboard, with state exposed via aria-pressed', async ({
    page,
  }) => {
    await openFirstGym(page);
    const filtersButton = page.getByRole('button', { name: 'Filters' });

    await page.getByRole('searchbox', { name: 'Search climbs and walls' }).focus();
    await page.keyboard.press('Tab');
    await expect(filtersButton).toBeFocused();
    await expect(filtersButton).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('Enter');
    await expect(filtersButton).toHaveAttribute('aria-expanded', 'true');

    const v0 = page.getByRole('region', { name: 'Route filters' }).getByRole('button', { name: 'V0', exact: true });
    await expect(v0).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Tab');
    await expect(v0).toBeFocused();
    await page.keyboard.press('Space');
    await expect(v0).toHaveAttribute('aria-pressed', 'true');
    // The active filter count is announced as text, not only as a coloured dot.
    await expect(filtersButton).toContainText('1 active');
  });

  test('layout toggle exposes the selected view without relying on colour', async ({ page }) => {
    await openFirstGym(page);
    const walls = page.getByRole('button', { name: 'Walls', exact: true });
    const list = page.getByRole('button', { name: 'List', exact: true });
    await expect(walls).toHaveAttribute('aria-pressed', 'true');
    await list.click();
    await expect(list).toHaveAttribute('aria-pressed', 'true');
    await expect(walls).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('heading', { name: 'All climbs' })).toBeVisible();
  });
});

test.describe('Accessibility — route setter admin', () => {
  test('admin dashboard and add-route form', async ({ page }) => {
    await openAdmin(page);
    await expectNoViolations(page);

    await page.getByRole('button', { name: 'Add route' }).click();
    await expect(page.getByRole('dialog', { name: 'Add New Route' })).toBeVisible();
    await expectNoViolations(page);
  });

  test('delete confirmation dialog', async ({ page }) => {
    await openAdmin(page);
    await page.getByRole('button', { name: 'Delete route' }).first().click();
    const confirm = page.getByRole('dialog', { name: 'Delete route?' });
    await expect(confirm).toBeVisible();
    // Focus starts on Cancel so pressing Enter can't delete by accident
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expectNoViolations(page);
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
  });

  test('map placement tab', async ({ page }) => {
    await openAdmin(page);
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Place routes on the map' })).toBeVisible();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await expectNoViolations(page);
  });
});

test.describe('Accessibility — account settings', () => {
  test('profile page and inline bio editor', async ({ page }) => {
    await login(page);
    await page.goto('/account');
    await expect(page.getByText('Profile Bio')).toBeVisible();
    await expectNoViolations(page);

    await page.getByText('Profile Bio').locator('xpath=following-sibling::div[1]').getByRole('button').click();
    await expect(page.getByLabel('Profile bio', { exact: true })).toBeVisible();
    await expectNoViolations(page);
  });
});
