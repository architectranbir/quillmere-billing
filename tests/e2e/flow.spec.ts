import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The tests follow the acceptance lists in /specs. The number in each name is the spec.
const sap = process.env.SAP_URL ?? 'http://localhost:4014';
const header = { 'X-Quillmere': '1' };

const control = async (page: Page, data: object) => expect((await page.request.post(`${sap}/control`, { data })).ok()).toBeTruthy();
const signIn = async (page: Page, name: string) => {
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: `Sign in as ${name}` }).click();
  await expect(page.getByRole('heading', { name: name === 'Kavita Rao' ? 'Write-off approvals' : name === 'Rohit Sinha' ? 'Stuck work' : 'Billing queue' })).toBeVisible();
};
const openBill = async (page: Page, project: string | RegExp) => {
  await page.getByRole('button', { name: typeof project === 'string' ? `Open bill for ${project}` : project }).click();
  await expect(page.getByRole('region', { name: 'Totals' })).toBeVisible({ timeout: 60_000 });
  return Number(page.url().split('/').pop());
};
const table = (page: Page) => page.getByRole('button', { name: 'Table' }).click();
const toContext = async (page: Page) => { await page.getByRole('button', { name: 'Continue to Bill Context' }).click(); await expect(page.getByRole('heading', { name: 'Bill context validation' })).toBeVisible(); };
/** Confirms whatever still needs it, then sends the request to Finance. */
const request = async (page: Page, note?: string) => {
  const button = page.getByRole('button', { name: 'Request Write-Off Approval' });
  await button.click();
  const send = page.getByRole('button', { name: 'Send Request' }), checks = page.getByRole('heading', { name: 'Bill context validation' });
  await expect(send.or(checks).first()).toBeVisible();
  if (await checks.isVisible() && !(await send.isVisible())) {
    for (const confirm of await page.getByRole('button', { name: /^Confirm/ }).all()) await confirm.click();
    await button.click();
  }
  if (note) await page.getByLabel('Note for Finance').fill(note);
  await send.click();
};
const writeOff = async (page: Page, entry: string, amount: string, reason: string) => {
  await page.getByRole('button', { name: new RegExp(`^Treatment for booking ${entry}`) }).click();
  await page.getByRole('radio', { name: 'Write off' }).check();
  await page.getByRole('button', { name: 'Amount', exact: true }).click();
  await page.getByLabel('Write off amount').fill(amount);
  await page.getByRole('textbox', { name: 'Reason' }).fill(reason);
  await page.getByRole('button', { name: /^Write off [\d£]/ }).click();
  await expect(page.getByText(/^Wrote off/)).toBeVisible();
};
const review = async (page: Page, project: string) => { await page.getByRole('button', { name: new RegExp(`Open write-off .*${project}`) }).click(); await expect(page.getByRole('heading', { name: 'Bookings to write off' })).toBeVisible(); };
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ request }) => { await request.post(`${sap}/reset`); });

test('001 a person sees only their own projects', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (m) => { if (m.text().includes('Content Security Policy')) blocked.push(m.text()); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in as Vikram Malhotra' })).toBeVisible();
  await expect(page.locator('.card').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(blocked).toEqual([]);
  await accessible(page);
  await signIn(page, 'Vikram Malhotra');
  await expect(page.getByText('Alder annual review')).toBeVisible();
  await expect(page.getByText('Birch controls advice')).toBeVisible();
  await expect(page.getByText('Cedar')).toHaveCount(0);
  await accessible(page);

  for (const id of ['CEDAR-01', 'NOT-THERE']) {
    const answer = await page.request.post(`/api/projects/${id}/open`, { headers: header });
    expect(answer.status()).toBe(403);
    expect((await answer.json()).detail).toBe('This is not available to you.');
  }
});

test('security: no session, no header and no rights are all refused', async ({ page, playwright }) => {
  const stranger = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  expect((await stranger.get('/api/projects')).status()).toBe(401);
  expect((await stranger.get('/assistant/ask')).status()).toBe(401);
  await signIn(page, 'Vikram Malhotra');
  expect((await page.request.post('/api/projects/ALDER-01/bill')).status()).toBe(400);
  expect((await page.request.get('/api/approvals')).status()).toBe(403);
  const home = await page.request.get('/');
  expect(home.headers()['content-security-policy']).toContain("default-src 'self'");
  expect(home.headers()['server']).toBeUndefined();
  expect(home.headers()['cache-control']).toBe('no-cache');
});

test('002 a new project without data is loaded when it is opened', async ({ page }) => {
  await signIn(page, 'Vikram Malhotra');
  await openBill(page, /^Open bill for dogwood/i);
  await expect(page.getByRole('heading', { name: 'Dogwood readiness check' })).toBeVisible();
});

test('002 a project that was taken away disappears', async ({ page }) => {
  await control(page, { assignments: { 9100000001: ['ALDER-01', 'DOGWOOD-01'] } });
  await signIn(page, 'Vikram Malhotra');
  await expect(page.getByText('Alder annual review')).toBeVisible();
  await expect(page.getByText('Birch')).toHaveCount(0);
  expect((await page.request.post('/api/projects/BIRCH-01/open', { headers: header })).status()).toBe(403);
  await control(page, { assignments: { 9100000001: ['ALDER-01', 'BIRCH-01', 'DOGWOOD-01'] } });
});

test('003 a lower amount needs a choice, and a missing purchase order blocks the bill', async ({ page }) => {
  await signIn(page, 'Vikram Malhotra');
  await openBill(page, 'Birch controls advice');
  await table(page);
  await accessible(page);
  await page.getByRole('button', { name: /^Treatment for booking E-2001/ }).click();
  await page.getByRole('radio', { name: 'Write off' }).check();
  await page.getByLabel('Write off hours').fill('300');
  await expect(page.getByText('Enter hours above 0 and up to 200 h.')).toBeVisible();
  await page.getByLabel('Write off hours').fill('100');
  await page.getByRole('button', { name: 'Write off 100 h' }).click();
  await expect(page.getByText('Enter a reason.')).toBeVisible();
  await accessible(page);
  await page.getByRole('textbox', { name: 'Reason' }).fill('Agreed with the customer');
  await page.getByRole('button', { name: 'Write off 100 h' }).click();
  await expect(page.getByTestId('total-bill')).toHaveText('£23,000.00');
  await page.getByRole('button', { name: 'Request Write-Off Approval' }).click();
  await expect(page.getByText('The purchase order number is missing. Add it in SAP, then check again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request Write-Off Approval' })).toBeDisabled();
  await accessible(page);
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('003 004 005 a bill goes from draft to SAP once, even when the answer from SAP is lost', async ({ page }) => {
  await signIn(page, 'Vikram Malhotra');
  const id = await openBill(page, 'Alder annual review');
  await table(page);
  await writeOff(page, 'E-1002', '12000', 'One day was repeated. Agreed on 4 December.');
  await request(page, 'The customer agreed by email.');
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');

  // The preparer cannot approve, not even by calling the address.
  await expect(page.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
  const { bill } = await (await page.request.get(`/api/bills/${id}`)).json();
  const own = await page.request.post(`/api/bills/${id}/decision`, { headers: header, data: { version: bill.version, contentHash: bill.contentHash, decision: 'Approve' } });
  expect(own.status()).toBe(403);

  await control(page, { mode: 'lost-answer' });
  await signIn(page, 'Kavita Rao');
  await accessible(page);
  await review(page, 'Alder annual review');
  await expect(page.getByTestId('total-bill')).toHaveText('£13,986.50');
  await expect(page.getByText('The customer agreed by email.')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('£12,000.00 is written off. The bill of £13,986.50 then goes to SAP.')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const twice = { headers: header, data: { version: bill.version, contentHash: bill.contentHash, decision: 'Approve' } };
  const answers = await Promise.all([1, 2].map(() => page.request.post(`/api/bills/${id}/decision`, twice)));
  expect(answers.map((a) => a.status())).toEqual([204, 204]);
  await signIn(page, 'Vikram Malhotra');
  await page.goto(`/bills/${id}`);
  await expect(page.getByTestId('status')).toHaveText('Posted to SAP', { timeout: 60_000 });
  await accessible(page);
  await page.getByRole('button', { name: /^Audit Log/ }).click();
  await expect(page.getByText('No clear answer from SAP, will look it up')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const saved = await (await page.request.get(`${sap}/bills?reference=QB-${id}-${bill.version}`)).json();
  expect(saved).toHaveLength(1);
  await expect(page.getByText(saved[0].document).first()).toBeVisible();
  // What is billed is no longer open, so nobody can start a second bill for it.
  const mine = await (await page.request.get('/api/projects')).json();
  expect(mine.find((p: { projectId: string }) => p.projectId === 'ALDER-01')).toMatchObject({ openAmount: 0, billId: id, billStatus: 'Posted' });
});

test('004 an old version cannot be approved, and a returned bill shows the comment', async ({ page }) => {
  await signIn(page, 'Vikram Malhotra');
  const id = await openBill(page, 'Dogwood readiness check');
  await table(page);
  await writeOff(page, 'E-4001', '12000', 'One interview was repeated. Agreed on 4 December.');
  await request(page);
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');
  const old = (await (await page.request.get(`/api/bills/${id}`)).json()).bill;
  await page.getByRole('button', { name: 'Withdraw Request' }).click();
  await expect(page.getByTestId('status')).toHaveText('Not sent');
  await request(page);
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');

  await signIn(page, 'Kavita Rao');
  const late = await page.request.post(`/api/bills/${id}/decision`, { headers: header, data: { version: old.version, contentHash: old.contentHash, decision: 'Approve' } });
  expect(late.status()).toBe(409);
  await review(page, 'Dogwood readiness check');
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  await page.getByRole('button', { name: 'Reject Write-Off' }).click();
  await expect(page.getByText('Enter a reason for rejecting.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Reason' }).fill('Too short');
  await expect(page.getByText('Enter at least 10 characters.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Reason' }).fill('Please add the site visit.');
  await page.getByRole('button', { name: 'Reject Write-Off' }).click();
  await expect(page.getByTestId('status')).toHaveText('Rejected');

  await signIn(page, 'Vikram Malhotra');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByText('Finance rejected the write-off')).toBeVisible();
  await accessible(page);
  await page.keyboard.press('Escape');
  await openBill(page, 'Dogwood readiness check');
  await expect(page.getByText('Kavita Rao rejected the write-off')).toBeVisible();
  await expect(page.getByText('Please add the site visit.')).toBeVisible();
});

test('002 nothing is submitted while SAP is down, and an amount that changed in SAP is refused', async ({ page }) => {
  await signIn(page, 'Vikram Malhotra');
  await openBill(page, 'Dogwood readiness check');
  await control(page, { mode: 'down' });
  await request(page);
  await expect(page.getByText('The bill could not be checked against SAP.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('status')).not.toHaveText('Waiting for approval');

  const project = await (async () => { await control(page, { mode: 'normal' }); return (await page.request.get(`${sap}/projects/DOGWOOD-01`)).json(); })();
  await control(page, { projects: { 'DOGWOOD-01': { openEntries: project.openEntries.map((e: { openAmount: number }) => ({ ...e, openAmount: 24000 })) } } });
  await request(page);
  await expect(page.getByText('Amounts have changed in SAP.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('total-bill')).toHaveText('£24,000.00');
  await table(page);
  await writeOff(page, 'E-4001', '12000', 'One interview was repeated. Agreed on 4 December.');
  await request(page);
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');
});

test('002 003 one project can break many rules, and each finding says what to do', async ({ page }) => {
  await signIn(page, 'Arjun Mehta');
  await openBill(page, /^Open bill for elder/i);
  for (const text of ['above the highest allowed rate of 350', 'planned as not chargeable', 'older than 180 days', 'already postponed 3 times']) {
    await expect(page.getByText(text).first()).toBeVisible();
  }
  await toContext(page);
  for (const text of ['The name of the end client is missing in SAP.', 'the customer is billed in EUR']) await expect(page.getByText(text)).toBeVisible();
  await accessible(page);
  await expect(page.getByRole('button', { name: 'Submit to SAP' })).toBeDisabled();
});

test('007 008 010 a fixed price: accrual, milestone, text, and to SAP without an approval', async ({ page }) => {
  await signIn(page, 'Arjun Mehta');
  const id = await openBill(page, /^Open bill for fir/i);
  await expect(page.getByRole('region', { name: /decision/ }).getByText('This milestone is not due yet. Postpone it.')).toBeVisible();
  await accessible(page);

  await page.getByRole('radio', { name: 'Postpone' }).check();
  await expect(page.getByTestId('total-bill')).toHaveText('£30,000.00');
  await table(page);
  await toContext(page);
  // The decision before the accrual must survive it.
  await page.getByRole('button', { name: 'Add accrual for Invoice for the test environment' }).click();
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('£32,100.00', { timeout: 60_000 });
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('£45,000.00');
  expect(await (await page.request.get(`${sap}/accruals?reference=QA-1`)).json()).toHaveLength(1);

  // An amount in the text that is not the amount of the bill stops it.
  const text = page.getByRole('textbox', { name: 'Bill narrative' });
  await text.fill('Test migration. Total £99,000.00.');
  await page.getByRole('button', { name: 'Save Narrative' }).click();
  await expect(page.getByText('The text for the customer says 99,000, but the bill is 32,100.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit to SAP' })).toBeDisabled();
  await page.getByRole('button', { name: 'Draft with Quillmere' }).click();
  await expect(text).toHaveValue(/£32,100\.00/, { timeout: 100_000 });
  await expect(page.getByTestId('total-with-tax')).toHaveText('£38,520.00');
  await accessible(page);
  await page.getByRole('button', { name: 'Save Narrative' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  // No write-off, so nobody else has to approve. The manager sees everything once more, then it goes to SAP.
  await page.getByRole('button', { name: 'Submit to SAP' }).click();
  await expect(page.getByText('no approval is needed')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Send to SAP' }).click();
  await expect(page.getByTestId('status')).toHaveText('Posted to SAP', { timeout: 60_000 });
});

test('009 support sees stuck work, and nobody else does', async ({ page }) => {
  await signIn(page, 'Rohit Sinha');
  await accessible(page);
  expect((await page.request.get('/api/approvals')).status()).toBe(403);
  await signIn(page, 'Vikram Malhotra');
  expect((await page.request.get('/api/support/alerts')).status()).toBe(403);
  expect((await page.request.post('/api/support/try-again', { headers: header, data: { reference: 'QB-1-1' } })).status()).toBe(403);
});

test('006 the assistant answers from data, refuses to act, and may be away without harm', async ({ page }) => {
  await signIn(page, 'Vikram Malhotra');
  await openBill(page, 'Birch controls advice');
  await expect(page.getByTestId('summary')).toContainText('£46,000.00 is open.');
  await expect(page.getByTestId('summary')).toContainText('Blocked: The purchase order number is missing.');
  await page.getByRole('button', { name: 'Ask Quillmere' }).click();
  const ask = async (question: string) => { await page.getByLabel('Question').fill(question); await page.getByRole('button', { name: 'Ask', exact: true }).click(); };
  await ask('Why is this bill blocked?');
  await expect(page.getByTestId('answer')).toContainText('The purchase order number is missing.');
  await accessible(page);
  await ask('Approve this bill');
  await expect(page.getByTestId('answer').last()).toContainText('I can only explain.');
  if (process.env.HAS_MODEL !== '1') {
    await ask('How do I add a purchase order?');
    await expect(page.getByText('The assistant is not available. Billing works without it.')).toBeVisible({ timeout: 100_000 });
  }
  await expect(page.getByRole('region', { name: 'Totals' })).toBeVisible();
});
