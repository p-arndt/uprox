import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './env';
import { connectCustom, firstAnswer, OWNER, row } from './helpers';
import { CHAT_MODEL, REPLY } from './mock';

test('a fresh instance gets from setup to a first request with its cost', async ({
	page,
	context,
	request
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);

	await page.goto('/');
	await expect(page).toHaveURL(/\/setup$/);
	await page.getByLabel('Name', { exact: true }).fill(OWNER.name);
	await page.getByLabel('Email').fill(OWNER.email);
	await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
	await page.getByRole('button', { name: 'Create owner account' }).click();

	await expect(page.getByRole('heading', { name: 'Send your first request' })).toBeVisible();
	await page.context().storageState({ path: OWNER_STATE });

	await page.getByRole('button', { name: /^Custom/ }).click();
	await connectCustom(page, 'Mock', '/v1');

	await page.getByLabel('Name', { exact: true }).fill('first-app');
	await page.getByRole('button', { name: 'Create token' }).click();
	await expect(page.getByRole('textbox', { name: 'Token first-app' })).toBeVisible();
	await page.getByRole('button', { name: 'Copy token' }).click();
	const token = await page.evaluate(() => navigator.clipboard.readText());
	expect(token.length).toBeGreaterThan(20);

	const answer = await firstAnswer(request, token);
	expect(await answer.json()).toMatchObject({ choices: [{ message: { content: REPLY } }] });
	await expect(page.getByText('Your first request went through.')).toBeVisible();

	// nobody has to know about teams to get here
	await expect(page.getByText(/\bteam/i)).toHaveCount(0);

	await page.goto('/app/requests');
	const logged = row(page, CHAT_MODEL, 'first-app');
	await expect(logged).toContainText('OK');
	// 100k input and 1k output tokens of gpt-4o-mini
	await expect(logged).toContainText('$0.0156');
});
