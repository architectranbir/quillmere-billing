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
  await expect(page.getByRole('heading', { name: name === 'Grace Okafor' ? 'Approvals' : name === 'Nia Boateng' ? 'Stuck work' : 'Billing queue' })).toBeVisible();
};
const openBill = async (page: Page, project: string | RegExp) => {
  await page.getByRole('button', { name: typeof project === 'string' ? `Open bill for ${project}` : project }).click();
  await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible({ timeout: 60_000 });
  return Number(page.url().split('/').pop());
};
// The last step always shows a summary first.
const submit = async (page: Page, to: 'Finance' | 'SAP') => {
  await page.getByRole('button', { name: to === 'Finance' ? 'Submit for approval' : 'Submit to SAP' }).click();
  await page.getByRole('button', { name: `Send to ${to}` }).click();
};
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ request }) => { await request.post(`${sap}/reset`); });

test('001 a person sees only their own projects', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (m) => { if (m.text().includes('Content Security Policy')) blocked.push(m.text()); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in as Maya Lindqvist' })).toBeVisible();
  await expect(page.locator('.card').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(blocked).toEqual([]);
  await accessible(page);
  await signIn(page, 'Maya Lindqvist');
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
  await signIn(page, 'Maya Lindqvist');
  expect((await page.request.post('/api/projects/ALDER-01/bill')).status()).toBe(400);
  expect((await page.request.get('/api/approvals')).status()).toBe(403);
  const home = await page.request.get('/');
  expect(home.headers()['content-security-policy']).toContain("default-src 'self'");
  expect(home.headers()['server']).toBeUndefined();
});

test('002 a new project without data is loaded when it is opened', async ({ page }) => {
  await signIn(page, 'Maya Lindqvist');
  await openBill(page, /^Open bill for dogwood/i);
  await expect(page.getByRole('heading', { name: 'Dogwood readiness check' })).toBeVisible();
});

test('002 a project that was taken away disappears', async ({ page }) => {
  await control(page, { assignments: { 9100000001: ['ALDER-01', 'DOGWOOD-01'] } });
  await signIn(page, 'Maya Lindqvist');
  await expect(page.getByText('Alder annual review')).toBeVisible();
  await expect(page.getByText('Birch')).toHaveCount(0);
  expect((await page.request.post('/api/projects/BIRCH-01/open', { headers: header })).status()).toBe(403);
  await control(page, { assignments: { 9100000001: ['ALDER-01', 'BIRCH-01', 'DOGWOOD-01'] } });
});

test('003 a lower amount needs a choice, and a missing purchase order blocks the bill', async ({ page }) => {
  await signIn(page, 'Maya Lindqvist');
  await openBill(page, 'Birch controls advice');
  await expect(page.getByText('The purchase order number is missing. Add it in SAP, then check again.')).toBeVisible();
  const line = page.getByTestId('E-2001');
  await line.getByLabel('Bill', { exact: true }).fill('10000');
  await expect(line.getByText('36000.00 is left. Choose postpone or write off for it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await line.getByLabel('Write off', { exact: true }).fill('36000');
  await expect(line.getByText('A write-off needs a reason.')).toBeVisible();
  await line.getByLabel('Reason for write-off').fill('Agreed with the customer');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved as version 1.')).toBeVisible();
  await expect(page.getByText('The write-off is 36,000, above the limit of 20,000.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await accessible(page);
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('003 004 005 a bill goes from draft to SAP once, even when the answer from SAP is lost', async ({ page }) => {
  await signIn(page, 'Maya Lindqvist');
  const id = await openBill(page, 'Alder annual review');
  const line = page.getByTestId('E-1002');
  await line.getByLabel('Bill', { exact: true }).fill('12000');
  await line.getByLabel('Write off', { exact: true }).fill('12000');
  await line.getByLabel('Reason for write-off').fill('One day was repeated. Agreed on 4 December.');
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await page.getByLabel('E-1002: This person is not planned').check();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('The write-off is above the limit of £10,000.00.')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Send to Finance' }).click();
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');

  // The preparer cannot approve, not even by calling the address.
  await expect(page.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
  const { bill } = await (await page.request.get(`/api/bills/${id}`)).json();
  const own = await page.request.post(`/api/bills/${id}/decision`, { headers: header, data: { version: bill.version, contentHash: bill.contentHash, decision: 'Approve' } });
  expect(own.status()).toBe(403);

  await control(page, { mode: 'lost-answer' });
  await signIn(page, 'Grace Okafor');
  await page.getByRole('button', { name: 'Review Alder annual review' }).click();
  await expect(page.getByTestId('total-bill')).toHaveText('£13,986.50');
  await accessible(page);
  await page.getByRole('button', { name: 'Approve £13,986.50' }).click();
  await expect(page.getByLabel('Comment for Maya Lindqvist (optional)')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const twice = { headers: header, data: { version: bill.version, contentHash: bill.contentHash, decision: 'Approve' } };
  const answers = await Promise.all([1, 2].map(() => page.request.post(`/api/bills/${id}/decision`, twice)));
  expect(answers.map((a) => a.status())).toEqual([204, 204]);
  await page.reload();
  await expect(page.getByTestId('status')).toHaveText('Posted to SAP', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Audit log' }).click();
  await expect(page.getByText('No clear answer from SAP, will look it up')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const saved = await (await page.request.get(`${sap}/bills?reference=QB-${id}-${bill.version}`)).json();
  expect(saved).toHaveLength(1);
  await expect(page.getByText(`SAP document ${saved[0].document}`)).toBeVisible();
});

const writeOff = async (page: Page, entry: string, bill: string, off: string) => {
  const line = page.getByTestId(entry);
  await line.getByLabel('Bill', { exact: true }).fill(bill);
  await line.getByLabel('Write off', { exact: true }).fill(off);
  await line.getByLabel('Reason for write-off').fill('One interview was repeated. Agreed on 4 December.');
};

test('004 an old version cannot be approved, and a returned bill shows the comment', async ({ page }) => {
  await signIn(page, 'Maya Lindqvist');
  const id = await openBill(page, 'Dogwood readiness check');
  await writeOff(page, 'E-4001', '11000', '12000');
  await submit(page, 'Finance');
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');
  const old = (await (await page.request.get(`/api/bills/${id}`)).json()).bill;
  await page.getByRole('button', { name: 'Take back to change' }).click();
  await expect(page.getByTestId('status')).toHaveText('Draft');
  await submit(page, 'Finance');
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');

  await signIn(page, 'Grace Okafor');
  const late = await page.request.post(`/api/bills/${id}/decision`, { headers: header, data: { version: old.version, contentHash: old.contentHash, decision: 'Approve' } });
  expect(late.status()).toBe(409);
  await page.getByRole('button', { name: 'Review Dogwood readiness check' }).click();
  await page.getByRole('button', { name: 'Return for change' }).click();
  await expect(page.getByRole('button', { name: 'Return', exact: true })).toBeDisabled();
  await page.getByLabel('Comment for Maya Lindqvist').fill('Please add the site visit.');
  await page.getByRole('button', { name: 'Return', exact: true }).click();
  await expect(page.getByTestId('status')).toHaveText('Returned for change');

  await signIn(page, 'Maya Lindqvist');
  await openBill(page, 'Dogwood readiness check');
  await expect(page.getByText('Returned: Please add the site visit.')).toBeVisible();
});

test('002 nothing is submitted while SAP is down, and an amount that changed in SAP is refused', async ({ page }) => {
  await signIn(page, 'Maya Lindqvist');
  await openBill(page, 'Dogwood readiness check');
  await control(page, { mode: 'down' });
  await submit(page, 'Finance');
  await expect(page.getByText('The bill could not be checked against SAP.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('status')).not.toHaveText('Waiting for approval');

  const project = await (async () => { await control(page, { mode: 'normal' }); return (await page.request.get(`${sap}/projects/DOGWOOD-01`)).json(); })();
  await control(page, { projects: { 'DOGWOOD-01': { openEntries: project.openEntries.map((e: { openAmount: number }) => ({ ...e, openAmount: 24000 })) } } });
  await submit(page, 'Finance');
  await expect(page.getByText('Amounts have changed in SAP.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('total-bill')).toHaveText('£24,000.00');
  await writeOff(page, 'E-4001', '12000', '12000');
  await submit(page, 'Finance');
  await expect(page.getByTestId('status')).toHaveText('Waiting for approval');
});

test('002 003 one project can break many rules, and each finding says what to do', async ({ page }) => {
  await signIn(page, 'Omar Reyes');
  await openBill(page, /^Open bill for elder/i);
  for (const text of ['The name of the end client is missing in SAP.', 'above the highest allowed rate of 350', 'the customer is billed in EUR', 'planned as not chargeable', 'older than 180 days', 'already postponed 3 times']) {
    await expect(page.getByText(text)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Submit to SAP' })).toBeDisabled();
});

test('007 008 010 a fixed price: accrual, milestone, text, and to SAP without an approval', async ({ page }) => {
  await signIn(page, 'Omar Reyes');
  const id = await openBill(page, /^Open bill for fir/i);
  await expect(page.getByText('This milestone is not due yet. Postpone it.')).toBeVisible();

  // What was typed before the accrual must survive it.
  const later = page.getByTestId('M-6002');
  await later.getByLabel('Bill', { exact: true }).fill('0');
  await later.getByLabel('Postpone', { exact: true }).fill('45000');
  await page.getByRole('button', { name: 'Add accrual for Invoice for the test environment' }).click();
  await expect(page.getByTestId(/^A-/)).toContainText('Invoice for the test environment', { timeout: 60_000 });
  await expect(later.getByLabel('Postpone', { exact: true })).toHaveValue('45000');
  expect(await (await page.request.get(`${sap}/accruals?reference=QA-1`)).json()).toHaveLength(1);

  // An amount in the text that is not the amount of the bill stops it.
  const text = page.getByRole('textbox', { name: 'Text for the customer' });
  await text.fill('Test migration. Total £99,000.00.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('The text for the customer says 99,000, but the bill is 32,100.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit to SAP' })).toBeDisabled();
  await page.getByRole('button', { name: 'Write a draft' }).click();
  await expect(text).toHaveValue(/£32,100\.00/, { timeout: 100_000 });
  await expect(page.getByTestId('total-with-tax')).toHaveText('£38,520.00');
  await accessible(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel(/are not booked yet/).check();
  // No write-off, so nobody else has to approve. The manager sees everything once more, then it goes to SAP.
  await page.getByRole('button', { name: 'Submit to SAP' }).click();
  await expect(page.getByText('No approval is needed. The bill goes to SAP now.')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Send to SAP' }).click();
  await expect(page.getByTestId('status')).toHaveText('Posted to SAP', { timeout: 60_000 });
});

test('009 support sees stuck work, and nobody else does', async ({ page }) => {
  await signIn(page, 'Nia Boateng');
  await accessible(page);
  expect((await page.request.get('/api/approvals')).status()).toBe(403);
  await signIn(page, 'Maya Lindqvist');
  expect((await page.request.get('/api/support/alerts')).status()).toBe(403);
  expect((await page.request.post('/api/support/try-again', { headers: header, data: { reference: 'QB-1-1' } })).status()).toBe(403);
});

test('006 the assistant answers from data, refuses to act, and may be away without harm', async ({ page }) => {
  await signIn(page, 'Maya Lindqvist');
  await openBill(page, 'Birch controls advice');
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
  await expect(page.getByTestId('E-2001')).toBeVisible();
});
