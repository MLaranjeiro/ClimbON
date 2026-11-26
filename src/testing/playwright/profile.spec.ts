import { test, expect, type Page } from '@playwright/test';
import { login, uniqueName } from './helpers';

// Profile management through the UI (F2.1, F2.3). Edits the test account's bio and
// username, checks they persist across a reload, then puts the originals back.

test.describe.configure({ mode: 'serial' });

async function openProfileSettings(page: Page) {
  await page.goto('/account');
  await expect(page.getByText('Profile Bio')).toBeVisible();
  // The page refetches the profile a few times while it loads; editing before that
  // settles lets a late response reset the form mid-save.
  await page.waitForLoadState('networkidle');
}

// While a field is being edited its row holds the Save and Cancel buttons, so wait
// for the form to close before reading the row's value button again.
async function saveAndWait(page: Page, fieldLabel: string) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel(fieldLabel, { exact: true })).toHaveCount(0);
}

function bioButton(page: Page) {
  return page.getByText('Profile Bio').locator('xpath=following-sibling::div[1]').getByRole('button');
}

function nameButton(page: Page) {
  return page.getByText('Name', { exact: true }).locator('xpath=following-sibling::div[1]').getByRole('button');
}

test.describe('Profile management (F2)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('F2.1 / F2.2: the dashboard shows the climber profile and stats', async ({ page }) => {
    for (const label of ['Hardest Climb', 'Total Sends', 'Grade Distribution', 'Uploaded beta', 'Recent activity']) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
  });

  test('F2.3.1: climber edits their profile bio and it persists', async ({ page }) => {
    await openProfileSettings(page);
    const original = (await bioButton(page).innerText()).trim();
    const newBio = uniqueName('Playwright bio');

    await bioButton(page).click();
    await page.getByLabel('Profile bio').fill(newBio);
    await saveAndWait(page, 'Profile bio');
    await expect(bioButton(page)).toHaveText(newBio);

    await page.reload();
    await expect(bioButton(page)).toHaveText(newBio);

    // Restore
    await bioButton(page).click();
    await page.getByLabel('Profile bio').fill(original === '—' ? '' : original);
    await saveAndWait(page, 'Profile bio');
  });

  test('F2.3.1: climber edits their username and it shows in the header', async ({ page }) => {
    await openProfileSettings(page);
    const original = (await nameButton(page).innerText()).trim();
    const newName = `pw_${Date.now().toString(36)}`;

    await nameButton(page).click();
    await page.getByLabel('Name').fill(newName);
    await saveAndWait(page, 'Name');
    await expect(nameButton(page)).toHaveText(newName);

    await page.reload();
    await expect(nameButton(page)).toHaveText(newName);

    // Restore
    await nameButton(page).click();
    await page.getByLabel('Name').fill(original);
    await saveAndWait(page, 'Name');
    await expect(nameButton(page)).toHaveText(original);
  });

  test('cancelling an edit leaves the bio unchanged', async ({ page }) => {
    await openProfileSettings(page);
    const original = (await bioButton(page).innerText()).trim();

    await bioButton(page).click();
    await page.getByLabel('Profile bio').fill('should not be saved');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Profile bio')).toHaveCount(0);
    await expect(bioButton(page)).toHaveText(original);
  });
});
