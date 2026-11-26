import { test, expect } from '@playwright/test';
import { ADMIN, login, openAdmin } from './helpers';

// The account the admin gives a role to and then revokes. It must have no role at the
// admin's gym. Defaults to the demo climber account.
const TARGET_EMAIL = process.env.TEST_TEAM_TARGET_EMAIL ?? 'mlaranjeirotest+climber@gmail.com';

// Gym admins assigning Route Setter / Gym Admin roles at their gym (F3.5).
// The admin tests give another account a Route Setter role, check it, and revoke it
// again. Set TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD to an account with a gym_admin
// role to run them.

test.describe.configure({ mode: 'serial' });

test.describe('Team management (F3.5)', () => {
  test('a route setter cannot see the Team tab', async ({ page }) => {
    await openAdmin(page);
    await expect(page.getByRole('button', { name: 'Routes', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Team', exact: true })).toHaveCount(0);
  });

  test.describe('as a gym admin', () => {
    test.skip(!ADMIN.email, 'Set TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD to run gym admin tests');

    test.beforeEach(async ({ page }) => {
      await login(page, ADMIN);
      await page.goto('/admin');
      await page.getByRole('button', { name: 'Team', exact: true }).click();
    });

    // If a test fails part-way, revoke the role it gave so the next run starts clean
    test.afterEach(async ({ page }) => {
      const memberRow = page.getByRole('row').filter({ hasText: TARGET_EMAIL });
      if ((await memberRow.count()) > 0) {
        await memberRow.getByRole('button', { name: 'Revoke' }).click();
        await expect(memberRow).toHaveCount(0);
      }
    });

    test('gym admin searches for a climber, makes them a Route Setter, then revokes it', async ({ page }) => {
      const search = page.getByRole('textbox', { name: 'Search users by username or email' });
      await search.fill(TARGET_EMAIL);

      const result = page.locator('div.rounded-lg.border').filter({ hasText: TARGET_EMAIL });
      await expect(result).toBeVisible();
      const username = (await result.locator('p').first().innerText()).trim();

      await result.getByRole('combobox', { name: `Role for ${username}` }).selectOption('route_setter');
      await result.getByRole('button', { name: 'Add', exact: true }).click();

      const memberRow = page.getByRole('row').filter({ hasText: TARGET_EMAIL });
      await expect(memberRow).toBeVisible();
      await expect(memberRow.getByText('Route Setter')).toBeVisible();

      await memberRow.getByRole('button', { name: 'Revoke' }).click();
      await expect(memberRow).toHaveCount(0);
    });

    test('an existing team member is not offered again in the search', async ({ page }) => {
      const search = page.getByRole('textbox', { name: 'Search users by username or email' });
      await search.fill(TARGET_EMAIL);
      const result = page.locator('div.rounded-lg.border').filter({ hasText: TARGET_EMAIL });
      await result.getByRole('button', { name: 'Add', exact: true }).click();
      const memberRow = page.getByRole('row').filter({ hasText: TARGET_EMAIL });
      await expect(memberRow).toBeVisible();

      // Searching again shows no match, so the same person can't be added twice
      await search.fill('');
      await search.fill(TARGET_EMAIL);
      await expect(page.getByText('No matching users.')).toBeVisible();
      await expect(result).toHaveCount(0);

      await memberRow.getByRole('button', { name: 'Revoke' }).click();
      await expect(memberRow).toHaveCount(0);
    });
  });
});
