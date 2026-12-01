import { test, expect, type Page } from '@playwright/test';
import { openAdmin, uniqueName } from './helpers';

// Placing routes on the gym map (F3.3) and seeing them on the climber map (F4.1.2).
// Creates a throwaway route, places it, checks the climber map, clears it, and deletes
// the route again so the real gym data is left as it was.

test.describe.configure({ mode: 'serial' });

function routeRow(page: Page, name: string) {
  return page.getByRole('row').filter({ hasText: name });
}

async function createRoute(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add route' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add New Route' });
  await dialog.getByLabel('Route Name').fill(name);
  await dialog.getByLabel('Grade', { exact: true }).selectOption('V3');
  await dialog.getByRole('button', { name: 'Save Route' }).click();
  await expect(dialog).toBeHidden();
  await expect(routeRow(page, name)).toBeVisible();
}

// Already logged in, so go straight to the admin page rather than through openAdmin().
async function backToAdmin(page: Page) {
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Route Setter admin' })).toBeVisible();
}

async function deleteRoute(page: Page, name: string) {
  await page.getByRole('button', { name: 'Routes', exact: true }).click();
  const row = routeRow(page, name);
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  if ((await row.count()) === 0) return;
  await row.getByRole('button', { name: 'Delete route' }).click();
  await page.getByRole('dialog', { name: 'Delete route?' }).getByRole('button', { name: 'Delete route' }).click();
  await expect(row).toHaveCount(0);
}

test.describe('Route map placement (F3.3, F4.1.2)', () => {
  test('route setter places a route on the map and climbers see it there', async ({ page }) => {
    test.setTimeout(120_000);
    const name = uniqueName('PW Map Pin');
    await openAdmin(page);
    await createRoute(page, name);
    const gymName = (await routeRow(page, name).getByRole('cell').nth(1).innerText()).trim();

    try {
      await page.getByRole('button', { name: 'Map', exact: true }).click();
      const map = page.getByTestId('route-placement-map');
      const hasMap = await map.waitFor({ timeout: 10000 }).then(() => true, () => false);
      test.skip(!hasMap, `${gymName} has no map image to place routes on`);

      await page.getByRole('searchbox', { name: 'Search routes to place' }).fill(name);
      const entry = page.getByTestId('placement-route').filter({ hasText: name });
      await expect(entry).toContainText('Not placed');

      // Each button's name is its visible text plus the route name for screen readers
      await entry.getByRole('button', { name: /^Place on map/ }).click();
      await expect(entry.getByRole('button', { name: /^Click the map…/ })).toHaveAttribute('aria-pressed', 'true');
      await expect(entry.getByRole('button', { name: /^Click the map…/ })).toHaveAccessibleName(
        new RegExp(`${name}$`),
      );

      // Click 30% across and 40% down the map image
      const box = (await map.boundingBox())!;
      await map.click({ position: { x: box.width * 0.3, y: box.height * 0.4 } });
      await expect(entry).toContainText('Placed');
      const pin = page.locator(`[data-testid="route-pin"][title^="${name}"]`);
      await expect(pin).toHaveCount(1);
      const style = await pin.getAttribute('style');
      expect(style).toMatch(/left: 30(\.\d+)?%/);
      expect(style).toMatch(/top: 40(\.\d+)?%/);

      // Climber view: the gym map shows a pin for the new route
      await page.goto('/gyms');
      await page.getByRole('main').getByRole('link', { name: gymName }).first().click();
      await page.goto(`${new URL(page.url()).pathname}/map`);
      await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();

      // Clearing the position removes the pin
      await backToAdmin(page);
      await page.getByRole('button', { name: 'Map', exact: true }).click();
      await page.getByRole('searchbox', { name: 'Search routes to place' }).fill(name);
      await entry.getByRole('button', { name: /^Clear/ }).click();
      await expect(entry).toContainText('Not placed');
      await expect(page.locator(`[data-testid="route-pin"][title^="${name}"]`)).toHaveCount(0);
    } finally {
      await backToAdmin(page);
      await deleteRoute(page, name);
    }
  });
});
