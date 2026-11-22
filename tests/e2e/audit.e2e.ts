import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, signInAdmin, testDb, uniqueSuffix } from './helpers';
import { pickOption } from './admin-helpers';

/**
 * The audit log (/app/audit): server-side search, filters and pagination.
 *
 * A project and token are created over the admin API (which audits a
 * "token.create" row), then gateway rows for that token are seeded straight
 * into the database: gateway traffic cannot be produced without a real
 * upstream. Every seeded row carries this run's marker, so searching for it
 * isolates them from whatever other specs logged. More rows than one page (50)
 * are seeded so "Load more" has something to fetch.
 *
 * The seeded gateway rows are removed again afterwards, so specs that assert on
 * traffic figures don't see them.
 */

const MARKER = `audlog-${uniqueSuffix()}`;
const PROJECT = `${MARKER}-svc`;
const TOKEN = `${MARKER}-token`;
const MODEL = `${MARKER}-model`;
const OK_ROWS = 55;
// ok rows + one denial + one error + the token.create admin row
const TOTAL = OK_ROWS + 3;
const PAGE_SIZE = 50;

let projectId = '';

test.beforeAll(async ({ browser }) => {
	const page = await browser.newPage();
	await signInAdmin(page);
	const svc = await page.request.post('/api/projects', { data: { name: PROJECT } });
	expect(svc.status()).toBe(201);
	projectId = ((await svc.json()) as { id: string }).id;
	const tok = await page.request.post('/api/tokens', { data: { name: TOKEN, projectId } });
	expect(tok.status()).toBe(201);
	const { id: tokenId, environmentId } = (await tok.json()) as {
		id: string;
		environmentId: string;
	};
	await page.close();

	const now = Date.now();
	const base = {
		project_id: projectId,
		token_id: tokenId,
		environment_id: environmentId,
		action: 'gateway.chat',
		provider: 'openai',
		model: MODEL,
		ip: '10.9.8.7',
		// postgres.js takes the column list from the first row, so every row needs every key
		detail: null as string | null,
		cost_usd: null as number | null,
		input_tokens: null as number | null,
		output_tokens: null as number | null
	};
	const rows = [];
	// older than the token.create row, so that one stays on top of the log
	for (let i = 0; i < OK_ROWS; i++) {
		rows.push({
			...base,
			status: 'ok',
			status_code: 200,
			latency_ms: 100 + i,
			created_at: new Date(now - (i + 2) * 60_000),
			// the newest success carries tokens and a cost, for the drawer's cost line
			...(i === 0 ? { input_tokens: 1700, output_tokens: 233, cost_usd: 0.0123 } : {})
		});
	}
	rows.push({
		...base,
		status: 'deny',
		status_code: 429,
		latency_ms: 2,
		detail: 'rate limit exceeded',
		created_at: new Date(now - 90_000)
	});
	rows.push({
		...base,
		status: 'error',
		status_code: 502,
		latency_ms: 800,
		detail: 'upstream unavailable',
		created_at: new Date(now - 100_000)
	});

	const sql = testDb();
	try {
		await sql`insert into audit_log ${sql(rows)}`;
	} finally {
		await sql.end();
	}
});

test.afterAll(async () => {
	if (!projectId) return;
	const sql = testDb();
	try {
		await sql`delete from audit_log where project_id = ${projectId} and action like 'gateway.%'`;
	} finally {
		await sql.end();
	}
});

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

const bodyRows = (page: Page) => page.locator('tbody tr');
// the count is mono and reads "N events", with a "+" while more rows exist
const summary = (page: Page) => page.locator('span.mono-data').filter({ hasText: /events?$/ });
// By aria-label rather than getByRole('combobox'): with a full page of rows the
// role query stalled the page until the test timed out (seen repeatedly).
const statusSelect = (page: Page) => page.locator('button[aria-label="Status"]');
const kindSelect = (page: Page) => page.locator('button[aria-label="Event kind"]');
const searchBox = (page: Page) =>
	page.getByRole('textbox', { name: 'Search action, model, project, token, IP…' });

test('search runs on the server, lives in the URL and survives a reload', async ({ page }) => {
	await page.goto('/app/audit');
	// typing before hydration lands in the server-rendered input without a
	// handler, so retry until the debounced search has reached the URL
	await expect(async () => {
		await searchBox(page).fill('');
		await searchBox(page).fill(MARKER);
		await expect(page).toHaveURL(new RegExp(`[?&]q=${MARKER}(&|$)`), { timeout: 2_000 });
	}).toPass();
	// a full page of matches, with more on the server
	await expect(bodyRows(page)).toHaveCount(PAGE_SIZE);
	await expect(summary(page)).toContainText(`${PAGE_SIZE}+ events`);

	await page.reload();
	await expect(searchBox(page)).toHaveValue(MARKER);
	await expect(bodyRows(page)).toHaveCount(PAGE_SIZE);
	for (const row of await bodyRows(page).all()) {
		await expect(row).toContainText(MARKER);
	}

	await page.getByRole('button', { name: 'Clear' }).click();
	await expect(page).not.toHaveURL(/[?&]q=/);
	await expect(searchBox(page)).toHaveValue('');
});

test('"Load more" appends the next page', async ({ page }) => {
	await page.goto(`/app/audit?q=${MARKER}`);
	await expect(bodyRows(page)).toHaveCount(PAGE_SIZE);
	const firstPage = await bodyRows(page).allTextContents();

	await page.getByRole('button', { name: 'Load more' }).click();
	await expect(bodyRows(page)).toHaveCount(TOTAL);
	await expect(summary(page)).toContainText(`${TOTAL} events`);
	await expect(summary(page)).not.toContainText('+');
	await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);

	// the first page is kept in place and the new rows come after it
	const all = await bodyRows(page).allTextContents();
	expect(all.slice(0, PAGE_SIZE)).toEqual(firstPage);
	expect(new Set(all).size).toBeGreaterThan(PAGE_SIZE);
});

test('status and kind filters narrow the log', async ({ page }) => {
	await page.goto(`/app/audit?q=${MARKER}`);
	await expect(bodyRows(page)).toHaveCount(PAGE_SIZE);

	await pickOption(page, statusSelect(page), 'Denied');
	await expect(page).toHaveURL(/[?&]status=denied(&|$)/);
	await expect(bodyRows(page)).toHaveCount(1);
	await expect(bodyRows(page)).toContainText('429');
	// the denial reason is visible under the action
	await expect(bodyRows(page).getByText('rate limit exceeded')).toHaveCount(1);

	await pickOption(page, statusSelect(page), '5xx');
	await expect(page).toHaveURL(/[?&]status=5xx(&|$)/);
	await expect(bodyRows(page)).toHaveCount(1);
	await expect(bodyRows(page)).toContainText('502');

	await pickOption(page, statusSelect(page), 'All statuses');
	await expect(page).not.toHaveURL(/[?&]status=/);

	await pickOption(page, kindSelect(page), 'Admin');
	await expect(page).toHaveURL(/[?&]kind=admin(&|$)/);
	await expect(bodyRows(page)).toHaveCount(1);
	await expect(bodyRows(page)).toContainText('Token created');

	await pickOption(page, kindSelect(page), 'Gateway');
	await expect(page).toHaveURL(/[?&]kind=gateway(&|$)/);
	await expect(bodyRows(page)).toHaveCount(PAGE_SIZE);
	await expect(bodyRows(page).filter({ hasText: 'Token created' })).toHaveCount(0);

	// filters combine, and a combination with no match says so
	await pickOption(page, kindSelect(page), 'Admin');
	await pickOption(page, statusSelect(page), 'Denied');
	await expect(page.getByText('No matching requests')).toBeVisible();
	await expect(bodyRows(page)).toHaveCount(0);
});

test('rows show readable action labels and the token name for gateway calls', async ({ page }) => {
	await page.goto(`/app/audit?q=${MARKER}`);

	const admin = bodyRows(page).filter({ hasText: 'Token created' });
	await expect(admin).toHaveCount(1);
	// the raw action id is kept as a tooltip, not as the label
	await expect(admin.locator('[title^="token.create"]')).toBeVisible();
	await expect(admin.getByRole('cell').nth(3)).toHaveText(`${PROJECT} / production`);

	const gateway = bodyRows(page).filter({ hasText: 'Chat request' }).first();
	await expect(gateway).not.toContainText('gateway.chat');
	// the machine token that made the call, then the project and environment
	await expect(gateway.getByRole('cell').nth(4)).toHaveText(TOKEN);
	await expect(gateway.getByRole('cell').nth(3)).toHaveText(`${PROJECT} / production`);
	await expect(gateway).toContainText(MODEL);
});

test('a row opens the request drawer, linked by ?req=, with its cost line', async ({ page }) => {
	await page.goto(`/app/audit?q=${MARKER}`);
	const priced = bodyRows(page).filter({ hasText: '1.7K → 233' });
	await expect(priced).toHaveCount(1);

	await priced.getByRole('link').first().click();
	await expect(page).toHaveURL(/[?&]req=[0-9a-f-]{36}/);
	const drawer = page.getByRole('dialog');
	await expect(drawer.getByRole('heading', { name: 'Cost' })).toBeVisible();
	await expect(drawer).toContainText('$0.0123');
	// the list stays behind the drawer
	await expect(bodyRows(page)).toHaveCount(PAGE_SIZE);

	// the drawer survives a reload, because the id is in the URL
	await page.reload();
	await expect(page.getByRole('dialog').getByRole('heading', { name: 'Cost' })).toBeVisible();

	await page.keyboard.press('Escape');
	await expect(page).not.toHaveURL(/[?&]req=/);
});
