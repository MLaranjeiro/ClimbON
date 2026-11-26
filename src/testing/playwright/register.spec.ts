import { test, expect } from '@playwright/test';

// Registration (F1.1). The validation tests run fully in the browser. The success test
// stubs Supabase's sign-up endpoint so it does not create a real account or send a
// confirmation email (the project's mail provider allows only a few emails an hour).

test.describe('Registration (F1.1)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/register');
  });

  test('F1.1.1: the form collects a username, email and password', async ({ page }) => {
    await expect(page.getByPlaceholder('Username')).toBeVisible();
    await expect(page.getByPlaceholder('Email')).toBeVisible();
    await expect(page.getByPlaceholder('Password')).toBeVisible();
  });

  test('empty submit names every missing field', async ({ page }) => {
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('alert')).toHaveText('Username, email, and password are required.');
    await expect(page).toHaveURL('/register');
  });

  test('malformed email is rejected', async ({ page }) => {
    await page.getByPlaceholder('Username').fill('newclimber');
    await page.getByPlaceholder('Email').fill('not-an-email');
    await page.getByPlaceholder('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.');
  });

  test('TC-02 / F1.1.2: a weak password lists every rule it breaks and is not submitted', async ({ page }) => {
    let signUpCalled = false;
    await page.route('**/auth/v1/signup**', (route) => {
      signUpCalled = true;
      return route.abort();
    });

    await page.getByPlaceholder('Username').fill('newclimber');
    await page.getByPlaceholder('Email').fill('newclimber@example.com');
    await page.getByPlaceholder('Password').fill('123');

    // Live checklist under the field while typing
    for (const rule of ['At least 8 characters', 'One uppercase letter', 'One lowercase letter', 'One special character']) {
      await expect(page.getByRole('listitem').filter({ hasText: rule })).toBeVisible();
    }

    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('alert')).toContainText('Password needs: At least 8 characters');
    expect(signUpCalled).toBe(false);
  });

  test('a password meeting every rule clears the checklist', async ({ page }) => {
    await page.getByPlaceholder('Password').fill('Password123!');
    await expect(page.getByText('At least 8 characters')).toHaveCount(0);
  });

  test('valid details create the account and ask the user to confirm their email', async ({ page }) => {
    let body: { email?: string; data?: { username?: string } } = {};
    await page.route('**/auth/v1/signup**', async (route) => {
      body = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '00000000-0000-0000-0000-000000000000',
          aud: 'authenticated',
          role: 'authenticated',
          email: body.email,
          user_metadata: body.data,
          identities: [{ id: 'x' }],
          created_at: new Date().toISOString(),
        }),
      });
    });

    await page.getByPlaceholder('Username').fill('newclimber');
    await page.getByPlaceholder('Email').fill('newclimber@example.com');
    await page.getByPlaceholder('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByText('newclimber@example.com')).toBeVisible();
    expect(body.email).toBe('newclimber@example.com');
    expect(body.data?.username).toBe('newclimber');
  });
});
