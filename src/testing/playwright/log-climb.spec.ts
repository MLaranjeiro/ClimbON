import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
import { CLIMBER, SETTER, login, uniqueName } from './helpers';

// End-to-end test for Milestone 3 (F5 climb logging and beta, F6 community rating,
// F2.2 profile stats), following the same flow as the demo: a climber logs a send with
// a grade vote, a quality rating, beta text and a video, sees the route's community
// figures and their profile update, then deletes the beta.
//
// It runs against the real Supabase project, so it creates its own route (as the setter
// account) to start from zero votes, and afterAll removes everything it created even if
// the test fails part-way.

config({ path: '.env.local', quiet: true });

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!;
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const BETA_VIDEO = { name: 'pw-beta.mp4', mimeType: 'video/mp4', buffer: Buffer.from('ClimbON Playwright test clip') };

// Setup and cleanup talk to Supabase's REST API directly (as the Postman tests do):
// Playwright's loader can't import @supabase/supabase-js under Node 22.
interface Session {
  token: string;
  userId: string;
}

async function signIn(account: { email: string; password: string }): Promise<Session> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Could not sign in ${account.email}: ${json.msg ?? json.error_description ?? res.status}`);
  return { token: json.access_token, userId: json.user.id };
}

// PostgREST (/rest/v1) or Storage (/storage/v1) request as the signed-in user. Always asks
// for the affected rows back, so deletes can be checked.
async function api<T = unknown>(session: Session, path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, data: (text ? JSON.parse(text) : null) as T };
}

let setter: Session;
let climber: Session;
let route: { id: number; name: string; gymPath: string };

// The stat tile's value is the truncated line under its label (see Dashboard statTiles).
function statTileValue(page: Page, label: string) {
  return page
    .getByText(label, { exact: true })
    .locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
    .locator('div.truncate');
}

async function readTotalSends(page: Page) {
  await page.goto('/');
  await expect(page.getByText('Loading…')).toHaveCount(0);
  return Number(await statTileValue(page, 'Total Sends').innerText());
}

async function openRouteDetails(page: Page) {
  await page.goto(route.gymPath);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search climbs and walls' }).fill(route.name);
  await page.getByRole('button', { name: new RegExp(route.name) }).click();
  const dialog = page.getByRole('dialog', { name: 'Route details' });
  await expect(dialog.getByRole('heading', { name: route.name })).toBeVisible();
  return dialog;
}

test.beforeAll(async () => {
  setter = await signIn(SETTER);
  climber = await signIn(CLIMBER);

  const { data: memberships } = await api<{ gym: { id: number; slug: string } }[]>(
    setter,
    `/rest/v1/gym_memberships?user_id=eq.${setter.userId}&select=gym:gyms(id,slug)&limit=1`,
  );
  const gym = memberships?.[0]?.gym;
  if (!gym) throw new Error(`${SETTER.email} needs a gym role to create the test route.`);

  const name = uniqueName('PW Log Climb');
  const created = await api<{ id: number }[]>(setter, '/rest/v1/routes', {
    method: 'POST',
    body: { route_name: name, gym_id: gym.id, grade: 'V4', status: 'active', styles: [], created_by: setter.userId },
  });
  if (!created.ok) throw new Error(`Could not create the test route: ${JSON.stringify(created.data)}`);
  route = { id: created.data[0].id, name, gymPath: `/gyms/${gym.slug}` };
});

test.afterAll(async () => {
  if (!route) return;

  // Anything the climber created on the test route, in case the test stopped early.
  const mine = `route_id=eq.${route.id}&user_id=eq.${climber.userId}`;
  const { data: betas } = await api<{ video_url: string | null }[]>(climber, `/rest/v1/beta?${mine}&select=video_url`);
  const videoPaths = (betas ?? [])
    .map((b) => b.video_url?.split('/object/public/beta-videos/')[1])
    .filter((p): p is string => !!p);
  if (videoPaths.length) {
    await api(climber, '/storage/v1/object/beta-videos', { method: 'DELETE', body: { prefixes: videoPaths } });
  }
  await api(climber, `/rest/v1/beta?${mine}`, { method: 'DELETE' });
  await api(climber, `/rest/v1/difficulty_ratings?${mine}`, { method: 'DELETE' });
  await api(climber, `/rest/v1/sends?${mine}`, { method: 'DELETE' });

  const deleted = await api<{ id: number }[]>(setter, `/rest/v1/routes?id=eq.${route.id}`, { method: 'DELETE' });
  if (!deleted.ok || !deleted.data?.length) {
    throw new Error(
      `Test route "${route.name}" (id ${route.id}) was left behind: ${JSON.stringify(deleted.data)}. ` +
        'A foreign-key error means the climber could not delete their own send or rating.',
    );
  }
});

test('Milestone 3: log a send with a rating and beta video, see the stats update, then delete the beta', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const betaText = `PW beta: drop knee on the starting hold ${Date.now().toString(36)}`;

  await login(page);
  const totalBefore = await readTotalSends(page);

  const dialog = await test.step('new route starts with no votes or beta', async () => {
    const d = await openRouteDetails(page);
    await expect(d.getByText('No community grades yet')).toBeVisible();
    await expect(d.getByText('No betas yet. Be the first to share one!')).toBeVisible();
    return d;
  });

  await test.step('F5.1 / F5.2 / F6.1 / F6.4: log a send with a grade vote, quality, beta text and video', async () => {
    await dialog.getByRole('button', { name: 'Log Climb' }).click();
    const submit = dialog.getByRole('button', { name: `Log Climb for ${route.name}` });
    await expect(submit).toBeDisabled();

    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    await dialog.getByRole('button', { name: '4 stars' }).click();
    await dialog.getByRole('button', { name: 'V5', exact: true }).click();
    await dialog.getByLabel('Notes (optional)').fill(betaText);

    await dialog.locator('input[type="file"]').setInputFiles(BETA_VIDEO);
    await expect(dialog.getByText(BETA_VIDEO.name)).toBeVisible(); // upload finished, preview shown

    await expect(submit).toBeEnabled();
    await submit.click();
  });

  await test.step('F6.2 / F6.3 / F6.5 / F5.3: route details show the community figures and the beta', async () => {
    await expect(dialog.getByRole('heading', { name: route.name })).toBeVisible();
    await expect(dialog.getByText('avg 5.0 · 1 send')).toBeVisible();
    await expect(dialog.getByText('4.0 · 1 rating')).toBeVisible();
    await expect(dialog.getByText('Community grade').locator('xpath=..')).toContainText('V5');
    await expect(dialog.getByText('Sent (V5)')).toBeVisible();

    await expect(dialog.getByText(betaText)).toBeVisible();
    await expect(dialog.locator('video')).toHaveAttribute('src', /\/beta-videos\//);
  });

  await test.step('TC-05 / F2.2: Total Sends on the profile went up by 1', async () => {
    expect(await readTotalSends(page)).toBe(totalBefore + 1);
    // Listed under Uploaded beta (F2.2.4), which shows the climber's beta videos
    await expect(page.getByRole('link', { name: `Show video for ${route.name}` })).toHaveAttribute('href', /\/beta-videos\//);
  });

  await test.step('climber deletes the beta, and its video is removed from storage', async () => {
    const { data: betas } = await api<{ video_url: string }[]>(
      climber,
      `/rest/v1/beta?route_id=eq.${route.id}&select=video_url`,
    );
    const videoUrl = betas[0]?.video_url;
    expect(videoUrl).toBeTruthy();

    await page.getByRole('button', { name: `Delete beta video for ${route.name}` }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete beta video?' });
    await expect(confirm).toContainText(route.name);
    await confirm.getByRole('button', { name: 'Delete video' }).click();
    await expect(page.getByRole('link', { name: `Show video for ${route.name}` })).toHaveCount(0);

    const { data: remaining } = await api<unknown[]>(climber, `/rest/v1/beta?route_id=eq.${route.id}&select=id`);
    expect(remaining).toHaveLength(0);
    // Ask Storage itself rather than loading the public URL: Supabase's CDN keeps serving
    // a cached copy of a public file for a while after it's deleted.
    const fileName = videoUrl.split('/').pop()!;
    const { data: files } = await api<{ name: string }[]>(climber, '/storage/v1/object/list/beta-videos', {
      method: 'POST',
      body: { prefix: climber.userId, search: fileName },
    });
    expect(files.map((f) => f.name), 'video file should be gone from the beta-videos bucket').not.toContain(fileName);
  });
});
