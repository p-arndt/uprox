import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './env';
import {
	addConnection,
	ask,
	createToken,
	expectStatus,
	firstAnswer,
	row,
	type Route
} from './helpers';
import { CHAT_MODEL, NATIVE_MODEL, REPLY } from './mock';

test.use({ storageState: OWNER_STATE });

/** What ends a complete stream of each format. */
const STREAM_END: Record<Route, string> = {
	'chat/completions': 'data: [DONE]',
	responses: 'response.completed',
	messages: 'message_stop'
};

test('one token reaches a model through all three APIs, streamed and buffered', async ({
	page,
	request
}) => {
	await addConnection(page, 'Native', '/native/v1', true);
	const token = await createToken(page, 'three-apis');
	await firstAnswer(request, token, { model: NATIVE_MODEL });

	// one model behind a Chat-only provider, one behind a provider with the Responses API,
	// so every route is served both untouched and translated
	for (const model of [CHAT_MODEL, NATIVE_MODEL]) {
		for (const route of Object.keys(STREAM_END) as Route[]) {
			await test.step(`${model} through /v1/${route}`, async () => {
				const buffered = await ask(request, token, { route, model });
				expect(buffered.status(), await buffered.text()).toBe(200);
				const body = await buffered.json();
				const text = {
					'chat/completions': () => body.choices[0].message.content,
					responses: () => body.output[0].content[0].text,
					messages: () => body.content[0].text
				}[route]();
				expect(text).toBe(REPLY);

				const streamed = await ask(request, token, { route, model, stream: true });
				expect(streamed.status()).toBe(200);
				const events = await streamed.text();
				expect(events).toContain(REPLY);
				expect(events).toContain(STREAM_END[route]);
			});
		}
	}
});

test('a budget refuses the next request, and a raised one lets it through again', async ({
	page,
	request
}) => {
	const token = await createToken(page, 'on-a-budget');
	await firstAnswer(request, token);

	await page.goto('/app/tokens');
	await page.getByRole('link', { name: 'on-a-budget' }).click();
	await page
		.getByRole('navigation', { name: 'Token pages' })
		.getByRole('link', { name: 'Limits' })
		.click();
	const budget = page.getByLabel('Daily budget', { exact: true });
	const save = page.getByRole('button', { name: 'Save limits' });

	await budget.fill('0.01');
	await save.click();
	await expect(page.getByText('Limits saved.')).toBeVisible();
	await expectStatus(request, token, 402);
	const refused = await ask(request, token);
	const { error } = await refused.json();

	await budget.fill('100');
	await save.click();
	await expect(page.getByText('Limits saved.')).toBeVisible();
	await expectStatus(request, token, 200);

	await page.goto('/app/requests?status=denied');
	await expect(row(page, 'Refused 402', 'on-a-budget').first()).toBeVisible();
	await expect(page.getByText(error.message).first()).toBeVisible();
});

test('a revoked token stops working', async ({ page, request }) => {
	const token = await createToken(page, 'short-lived');
	await firstAnswer(request, token);

	await page.goto('/app/tokens');
	await page.getByRole('button', { name: 'Actions for short-lived' }).click();
	await page.getByRole('menuitem', { name: 'Revoke…' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke token' }).click();
	await expect(page.getByRole('link', { name: 'short-lived' })).toHaveCount(0);

	await expectStatus(request, token, 401);
});

test('an alias falls back to the next provider when the first one fails', async ({
	page,
	request
}) => {
	await addConnection(page, 'Broken', '/broken/v1');

	await page.goto('/app/models?tab=aliases');
	await page.getByRole('button', { name: 'New alias' }).first().click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Name', { exact: true }).fill('smart');
	for (const [i, target] of [`broken/${CHAT_MODEL}`, `mock/${CHAT_MODEL}`].entries()) {
		if (i > 0) await dialog.getByRole('button', { name: 'Add fallback' }).click();
		await dialog.getByRole('button', { name: `Target ${i + 1}`, exact: true }).click();
		await page.getByPlaceholder('Search or type a model').fill(target);
		await page.getByRole('option', { name: target }).first().click();
	}
	await dialog.getByRole('button', { name: 'Create alias' }).click();
	await expect(row(page, 'smart')).toBeVisible();

	const token = await createToken(page, 'uses-the-alias');
	const answer = await firstAnswer(request, token, { model: 'smart' });
	expect(await answer.json()).toMatchObject({ choices: [{ message: { content: REPLY } }] });
});
