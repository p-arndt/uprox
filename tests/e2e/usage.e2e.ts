import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, signInAdmin, testDb } from './helpers';

/**
 * The costs page (/app/usage). Gateway traffic cannot be produced from
 * the UI without a real upstream, so audit rows are seeded straight into the
 * test database. Rows span the last ~80 days (plus a few minutes ago, so the
 * rolling windows always contain traffic) across two projects and two models.
 *
 * The seed is idempotent (fixed project names, skipped when present): Playwright
 * re-runs `beforeAll` in a fresh worker after a failure, and a second copy of the
 * traffic would both change the figures and be hidden by the page's query cache.
 */

const ALPHA = 'usage-e2e-alpha';
const BETA = 'usage-e2e-beta';
let alphaId = '';

const DAY_MS = 86_400_000;

test.beforeAll(async ({ browser }) => {
	// the first sign-in bootstraps the instance if this spec runs alone
	const page = await browser.newPage();
	await signInAdmin(page);
	await page.close();

	const sql = testDb();
	try {
		const existing = await sql<{ id: string; name: string }[]>`
			select id, name from project where name in (${ALPHA}, ${BETA})
		`;
		if (existing.length === 2) {
			alphaId = existing.find((s) => s.name === ALPHA)!.id;
			return;
		}

		// every non-sandbox project belongs to a team, so the seed files under the Default team
		const [defaultTeam] = await sql<{ id: string }[]>`
			select id from team where slug = 'default' and deleted_at is null
		`;
		if (!defaultTeam) throw new Error('the Default team is missing');
		const [alpha, beta] = await sql<{ id: string }[]>`
			insert into project ${sql([
				{ name: ALPHA, type: 'agent', description: 'e2e usage seed', team_id: defaultTeam.id },
				{ name: BETA, type: 'workload', description: 'e2e usage seed', team_id: defaultTeam.id }
			])}
			returning id
		`;
		if (!alpha || !beta) throw new Error('seeding the usage projects returned no rows');
		alphaId = alpha.id;

		const now = Date.now();
		const rows = [];
		// one request per "slot": minutes ago up to 80 days back, alternating
		// projects and models so every grouping has more than one series
		const offsets = [2 * 60_000, 10 * 60_000, 60 * 60_000];
		for (let day = 1; day <= 80; day += 3) offsets.push(day * DAY_MS + 3_600_000);
		offsets.forEach((offset, i) => {
			const alphaRow = i % 2 === 0;
			rows.push({
				project_id: alphaRow ? alpha.id : beta.id,
				action: 'gateway.chat',
				provider: 'openai',
				model: alphaRow ? 'gpt-5.5' : 'gpt-4o-mini',
				status: 'ok',
				status_code: 200,
				cost_usd: alphaRow ? '1.250000' : '0.420000',
				input_tokens: 12_000 + i * 10,
				output_tokens: 800 + i,
				provider_cached_tokens: 2_000,
				context_tier: 'standard',
				latency_ms: 400 + i * 7,
				ip: '10.0.0.1',
				created_at: new Date(now - offset)
			});
		});
		// a denial inside the rolling windows, so the status dimension has two values
		rows.push({
			project_id: beta.id,
			action: 'gateway.chat',
			provider: 'openai',
			model: 'gpt-4o-mini',
			status: 'deny',
			status_code: 429,
			cost_usd: null,
			input_tokens: null,
			output_tokens: null,
			provider_cached_tokens: null,
			context_tier: null,
			latency_ms: 3,
			ip: '10.0.0.1',
			created_at: new Date(now - 5 * 60_000)
		});
		await sql`insert into audit_log ${sql(rows)}`;
	} finally {
		await sql.end();
	}
});

/** Wait until every streamed panel on screen has settled. */
async function expectStreamsSettled(page: Page) {
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
	await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
	await expect(page.getByText('This panel could not be loaded')).toHaveCount(0);
	await expect(page.getByText('Comparison unavailable')).toHaveCount(0);
}

/**
 * The value under a headline label ("Spend", "Requests", ...). The label and the
 * value sit in sibling blocks: the value is the first paragraph of the cell after the label.
 */
const headlineValue = (page: Page, label: string) =>
	page.locator(`xpath=//p[normalize-space()="${label}"]/following-sibling::div[1]/p[1]`).first();

/** The popover a toolbar dropdown opens. */
const popover = (page: Page) => page.locator('[data-slot="popover-content"]');

test.describe('cost analysis page', () => {
	let errors: string[];

	test.beforeEach(async ({ page }) => {
		errors = collectPageErrors(page);
		await signInAdmin(page);
	});

	test.afterEach(() => {
		expect(errors, 'browser console errors').toEqual([]);
	});

	test('renders the headline and chart with non-zero spend', async ({ page }) => {
		await page.goto('/app/usage?range=30d&group=project');

		await expect(page.getByRole('heading', { name: 'Costs' })).toBeVisible();
		await expect(headlineValue(page, 'Spend')).toHaveText(/\$\d/);
		await expect(headlineValue(page, 'Spend')).not.toHaveText(/^\$0\.00$/);
		await expect(headlineValue(page, 'Requests')).not.toHaveText(/^0$/);

		const chart = page.locator('[data-slot="card"]').filter({ hasText: 'Spend over time' });
		await expect(chart).toBeVisible();
		await expect(chart.locator('svg').first()).toBeVisible();

		// the breakdown lists both seeded projects, linking to their detail pages
		await expect(page.getByRole('link', { name: ALPHA, exact: true })).toBeVisible();
		await expect(page.getByRole('link', { name: BETA, exact: true })).toBeVisible();
	});

	test('streamed panels resolve without inline errors', async ({ page }) => {
		await page.goto('/app/usage?range=30d');
		await expectStreamsSettled(page);

		// the previous-period comparison landed in the headline, and its tooltip
		// names the exact dates it compares against
		const comparison = page.getByText('vs prev.').first();
		await expect(comparison).toBeVisible();
		await comparison.hover();
		await expect(page.getByText(/^Compared with .*\d{4}/).first()).toBeVisible();

		// each secondary panel is behind a tab; open every one that is offered
		for (const tab of ['What changed', 'Composition', 'Efficiency', 'Budgets']) {
			const trigger = page.getByRole('tab', { name: tab });
			if ((await trigger.count()) === 0) continue;
			await trigger.click();
			await expect(trigger).toHaveAttribute('data-state', 'active');
			await expectStreamsSettled(page);
		}
		// with two models, two projects and a previous window, these must be offered
		await expect(page.getByRole('tab', { name: 'Composition' })).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Efficiency' })).toBeVisible();
	});

	test('switching the range updates the URL and the content', async ({ page }) => {
		await page.goto('/app/usage?range=30d');
		const description = page
			.locator('[data-slot="card"]')
			.filter({ hasText: 'Spend over time' })
			.getByText(/ · by model · /);
		await expect(description).toContainText('30 days');
		const spend30 = await headlineValue(page, 'Spend').textContent();

		for (const [key, label] of [
			['7d', '7 days'],
			['90d', '90 days']
		] as const) {
			// the range picker's trigger is labelled with the active range
			await page.getByRole('button', { name: /^\d+ days$/ }).click();
			await popover(page).getByRole('link', { name: label, exact: true }).click();
			await expect(page).toHaveURL(new RegExp(`[?&]range=${key}(&|$)`));
			await expect(description).toContainText(label);
			await expectStreamsSettled(page);
		}

		// 90 days covers every seeded row, 30 days only part of them
		await expect(headlineValue(page, 'Spend')).not.toHaveText(spend30 ?? '');
	});

	test('changing group-by regroups the breakdown', async ({ page }) => {
		// model is the default grouping, so it is not in the URL
		await page.goto('/app/usage?range=30d');
		await expect(page.getByText('Detail by model')).toBeVisible();
		await expect(page.getByRole('cell', { name: 'gpt-5.5' }).first()).toBeVisible();

		await page.getByRole('button', { name: /Group by/ }).click();
		await popover(page).getByRole('button', { name: 'Project', exact: true }).click();

		await expect(page).toHaveURL(/[?&]group=project(&|$)/);
		await expect(page.getByText('Detail by project')).toBeVisible();
		await expect(page.getByRole('button', { name: /Group by\s*Project/ })).toBeVisible();
		await expect(page.getByRole('link', { name: ALPHA, exact: true })).toBeVisible();
		await expect(page.getByRole('link', { name: BETA, exact: true })).toBeVisible();
		await expectStreamsSettled(page);
	});

	test('adds and removes a filter pill', async ({ page }) => {
		await page.goto('/app/usage?range=30d&group=project');
		await expectStreamsSettled(page);

		await page.getByRole('button', { name: 'Add filter' }).click();
		await popover(page).getByRole('button', { name: 'Project', exact: true }).click();
		await popover(page).locator('[data-slot="command-item"]').filter({ hasText: ALPHA }).click();

		await expect(page).toHaveURL(new RegExp(`[?&]f=project(%3A|:)${alphaId}`));
		await page.keyboard.press('Escape');

		const remove = page.getByRole('button', { name: `Remove filter Project: ${ALPHA}` });
		await expect(remove).toBeVisible();
		// the filtered breakdown no longer lists the other project
		await expect(page.getByRole('link', { name: BETA, exact: true })).toHaveCount(0);

		await remove.click();
		await expect(page).not.toHaveURL(/[?&]f=/);
		await expect(remove).toHaveCount(0);
		await expect(page.getByRole('link', { name: BETA, exact: true })).toBeVisible();
	});

	test('refresh reloads with fresh=1 and then strips it from the URL', async ({ page }) => {
		await page.goto('/app/usage?range=30d&group=project');
		await expectStreamsSettled(page);

		const freshRequest = page.waitForRequest((req) => req.url().includes('fresh=1'));
		await page.getByRole('button', { name: 'Refresh usage' }).click();
		await freshRequest;

		await expect(page.getByRole('button', { name: 'Refresh usage' })).toBeEnabled();
		await expect(page).not.toHaveURL(/fresh=/);
		// the rest of the view state survives the refresh
		await expect(page).toHaveURL(/[?&]range=30d(&|$)/);
		await expect(page).toHaveURL(/[?&]group=project(&|$)/);
		await expectStreamsSettled(page);
	});

	test('export links return CSV', async ({ page }) => {
		await page.goto('/app/usage?range=30d&group=project');

		for (const [item, header] of [
			['Breakdown (CSV)', 'Project,Detail,Spend (USD)'],
			['Time series (CSV)', 'Bucket,Project,Spend (USD)']
		] as const) {
			await page.getByRole('button', { name: 'Export' }).click();
			const link = page.getByRole('menuitem', { name: item });
			const href = await link.getAttribute('href');
			expect(href).toContain('group=project');
			await page.keyboard.press('Escape');

			const res = await page.request.get(href!);
			expect(res.status()).toBe(200);
			expect(res.headers()['content-type']).toContain('text/csv');
			const body = await res.text();
			expect(body).toContain(header);
			expect(body).toContain(ALPHA);
		}
	});

	test('a window without traffic renders the empty state', async ({ page }) => {
		await page.goto('/app/usage?range=custom&from=2001-01-01&to=2001-01-02');

		await expect(page.getByRole('heading', { name: 'Costs' })).toBeVisible();
		const empty = page.getByText(/No gateway traffic for/);
		await expect(empty).toBeVisible();
		// the custom range is labelled as a readable date span (en-US in Playwright)
		await expect(empty).toContainText(/Jan 1\s*–\s*2, 2001/);
		await expectStreamsSettled(page);
		// the range label is interpolated, not the template source
		// (regression from d4ab6a8, src/lib/components/usage-workbench.svelte:81-83)
		await expect(empty).not.toContainText('rangeLabel=');

		// the gateway has traffic outside this window, so the page says when it
		// last saw a request instead of implying nothing was ever proxied
		await expect(page.getByText(/^Last request:/)).toBeVisible();
		await expect(page.getByText('Nothing proxied yet')).toHaveCount(0);

		// a custom window offers the rolling presets to widen to
		const widen7 = page.getByRole('link', { name: 'Show 7 days' });
		await expect(widen7).toBeVisible();
		await expect(page.getByRole('link', { name: 'Show 30 days' })).toBeVisible();
		await widen7.click();
		await expect(page).toHaveURL(/[?&]range=7d(&|$)/);
		await expect(empty).toHaveCount(0);
		await expect(headlineValue(page, 'Requests')).not.toHaveText(/^0$/);
	});

	test('the requests cell carries the errors and denials as a sub-line', async ({ page }) => {
		await page.goto('/app/usage?range=7d');
		await expectStreamsSettled(page);

		await expect(headlineValue(page, 'Requests')).not.toHaveText(/^0$/);
		await expect(page.locator('p:text-is("Errors & denials")')).toHaveCount(0);
		await expect(
			page.locator('p.mono-data', { hasText: /\d+ errors · [1-9]\d* denied/ })
		).toBeVisible();
	});

	test('the chart metric switch is kept in the URL', async ({ page }) => {
		await page.goto('/app/usage?range=30d');
		const metrics = page.getByRole('group', { name: 'Chart metric' });
		await expect(metrics.getByRole('button', { name: 'Spend' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);

		await metrics.getByRole('button', { name: 'Tokens' }).click();
		await expect(page).toHaveURL(/[?&]metric=tokens(&|$)/);
		await expect(page.getByText('Tokens over time')).toBeVisible();

		// a reload (or a shared link) restores the picked metric
		await page.reload();
		await expect(metrics.getByRole('button', { name: 'Tokens' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expect(page.getByText('Tokens over time')).toBeVisible();

		// the default metric is not spelled out in the URL
		await metrics.getByRole('button', { name: 'Spend' }).click();
		await expect(page).not.toHaveURL(/[?&]metric=/);
		await expect(page.getByText('Spend over time')).toBeVisible();
	});

	test('a budget ceiling is listed under the Budgets tab', async ({ page }) => {
		await setInstanceMonthlyBudget(page, '100000');
		try {
			await page.goto('/app/usage?range=30d&tab=budgets');
			await expectStreamsSettled(page);

			await expect(page.getByRole('tab', { name: 'Budgets' })).toHaveAttribute(
				'data-state',
				'active'
			);
			const row = page.getByRole('listitem').filter({ hasText: 'Instance ceiling' });
			await expect(row).toBeVisible();
			await expect(row).toContainText('of $100,000.00');
			await expect(row).toContainText('monthly');
		} finally {
			// an instance ceiling is enforced by the gateway, so never leave one behind
			await setInstanceMonthlyBudget(page, '');
		}
	});
});

/** Set (or with '' clear) the instance's monthly ceiling through the settings page. */
async function setInstanceMonthlyBudget(page: Page, value: string) {
	await page.goto('/app/settings/budgets');
	const monthly = page.getByLabel('Monthly ceiling (USD)');
	await monthly.fill(value);
	// an unchanged value leaves nothing to save, so the bar stays hidden
	const bar = page.getByRole('status').filter({ hasText: 'Unsaved changes' });
	if (await bar.count()) {
		await bar.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByText('Settings saved').first()).toBeVisible();
	}
}

test.describe('scope switcher', () => {
	let errors: string[];

	test.beforeEach(async ({ page }) => {
		errors = collectPageErrors(page);
		await signInAdmin(page);
	});

	test.afterEach(() => {
		expect(errors, 'browser console errors').toEqual([]);
	});

	test('a project picked on Costs is kept in the URL and through the dock to Requests', async ({
		page
	}) => {
		await page.goto('/app/usage?range=30d');
		await page.getByRole('button', { name: 'Project scope' }).click();
		await page.getByRole('option', { name: ALPHA }).click();
		await expect(page).toHaveURL(new RegExp(`[?&]project=${alphaId}(&|$)`));
		await expect(page.getByRole('button', { name: 'Project scope' })).toContainText(ALPHA);

		// the scope rides along on the scoped dock links, so the scope stays on Requests
		await page.getByRole('button', { name: /^Monitor\b/ }).click();
		await page
			.getByRole('navigation', { name: 'Monitor', exact: true })
			.getByRole('link', { name: /^Requests\b/ })
			.click();
		await expect(page).toHaveURL(new RegExp(`/app/audit\\?.*project=${alphaId}`));
		await expect(page.getByRole('button', { name: 'Project scope' })).toContainText(ALPHA);
	});
});
