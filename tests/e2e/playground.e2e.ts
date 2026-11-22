import { test, expect } from '@playwright/test';
import { collectPageErrors, signInAdmin, uniqueSuffix } from './helpers';
import { MOCK_MODEL, mockReply } from './mock-upstream';
import { createMockProviderKey } from './gateway-helpers';

/**
 * The playground against the local mock upstream: a model with a key and a price,
 * one streamed chat turn, then the same request seen in the Requests log under the
 * sandbox's internal Playground token.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

test('a playground reply streams in, shows its cost and latency, and is audited', async ({
	page
}) => {
	const suffix = uniqueSuffix();
	await createMockProviderKey(page, `playground-${suffix}`);
	// the picker lists priced models only, so the mock gets a price to be chosen
	const price = await page.request.post('/api/pricing', {
		data: { model: MOCK_MODEL, provider: 'ollama', inputPerMtok: 1, outputPerMtok: 2 }
	});
	expect([201, 409]).toContain(price.status());

	await page.goto('/app/playground');
	await expect(page.getByRole('heading', { name: 'Playground' })).toBeVisible();
	await page.getByLabel('Model', { exact: true }).selectOption(MOCK_MODEL);

	const prompt = `hello from the playground ${suffix}`;
	await page.getByRole('textbox', { name: `Message ${MOCK_MODEL}` }).fill(prompt);
	await page.getByRole('button', { name: 'Send', exact: true }).click();

	await expect(page.getByText(mockReply(prompt), { exact: true })).toBeVisible();
	// 12 prompt and 7 completion tokens from the mock, priced at $1 and $2 per Mtok
	const stats = page.locator('p', { hasText: 'first token' });
	await expect(stats).toContainText('12 in');
	await expect(stats).toContainText('7 out');
	await expect(stats).toContainText('$0.000026');
	await expect(stats).toContainText('total');

	// the same request is in the Requests log, under the internal token
	await page.goto(`/app/audit?kind=gateway&model=${MOCK_MODEL}`);
	await expect(page.getByRole('heading', { name: 'Requests' })).toBeVisible();
	const row = page
		.getByRole('row')
		.filter({ has: page.getByRole('cell') })
		.filter({ hasText: 'Playground (internal)' })
		.first();
	await expect(row).toContainText('200');
	await expect(row).toContainText(`ollama · ${MOCK_MODEL}`);

	// and the internal token is not something the Tokens list offers to manage
	await page.goto('/app/tokens');
	await expect(page.getByRole('heading', { name: 'Tokens', exact: true })).toBeVisible();
	await expect(page.getByText('Playground (internal)')).toHaveCount(0);
});
