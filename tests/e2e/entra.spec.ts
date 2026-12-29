import { expect, test, type Page } from '@playwright/test';

// Company sign-in, against dev/entra-stub. Run it with ./dev.sh entra
const entra = 'http://localhost:4015';
const header = { 'X-Quillmere': '1' };
const signIn = async (page: Page, person: string) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in with your company account' }).click();
  await page.getByRole('link', { name: person }).click();
};
const control = async (page: Page, data: object) => (await page.request.post(`${entra}/control`, { data })).json();

test('a person signs in with the company account and works with real rights', async ({ page, context }) => {
  await signIn(page, 'vikram');
  await expect(page.getByRole('heading', { name: 'Billing queue' })).toBeVisible();
  await expect(page.getByText('Alder annual review')).toBeVisible();
  await expect(page.getByText('Cedar')).toHaveCount(0);

  // Opening a bill needs tokens between the services too. Birch, because Alder may be posted already by the other tests, and a posted bill has no totals to change.
  await page.getByRole('button', { name: 'Open bill for Birch controls advice' }).click();
  await expect(page.getByRole('region', { name: 'Totals' })).toBeVisible({ timeout: 60_000 });
  expect((await page.request.get('/api/approvals')).status()).toBe(403);

  // The browser gets one closed cookie and no token.
  const cookies = (await context.cookies()).filter((c) => c.name.startsWith('quillmere'));
  expect(cookies.length).toBeGreaterThan(0);
  for (const c of cookies) expect([c.httpOnly, c.sameSite, c.value.startsWith('eyJ')]).toEqual([true, 'Strict', false]);

  await page.getByRole('button', { name: /^Profile/ }).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in with your company account' })).toBeVisible();
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('the test users are gone, and a made-up answer signs nobody in', async ({ page }) => {
  expect((await page.request.post('/auth/sign-in', { headers: header, data: { signInName: 'vikram@example.test' } })).ok()).toBeFalsy();
  await page.goto('/auth/callback?code=made-up&state=made-up');
  await expect(page.getByText('The sign-in did not work. Please try again.')).toBeVisible();
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('a colleague who does not use the application gets no further', async ({ page }) => {
  await signIn(page, 'stranger');
  await expect(page.getByText('This is not available to you.')).toBeVisible();
});

test('a session goes on with new tokens, and ends when the account is blocked', async ({ page }) => {
  await control(page, { seconds: 200, refreshes: 0 }); // shorter than the time at which a new token is fetched
  await signIn(page, 'vikram');
  await expect(page.getByRole('heading', { name: 'Billing queue' })).toBeVisible();
  expect((await control(page, {})).refreshes).toBeGreaterThan(0);
  await control(page, { blocked: ['vikram@example.test'] });
  expect((await page.request.get('/api/me')).status()).toBe(401);
  await control(page, { seconds: 3600, blocked: [] });
});
