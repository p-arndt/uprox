import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { CONSOLE_URL, GATEWAY_URL, MOCK_URL } from './env';
import { CHAT_MODEL, MOCK_KEY } from './mock';

export const OWNER = {
	name: 'Olivia Owner',
	email: 'owner@example.com',
	password: 'e2e-owner-password'
};

export type Route = 'chat/completions' | 'responses' | 'messages';

/** One request as an app would send it. */
export function ask(
	request: APIRequestContext,
	token: string,
	{
		route = 'chat/completions',
		model = CHAT_MODEL,
		stream = false
	}: { route?: Route; model?: string; stream?: boolean } = {}
) {
	const messages = [{ role: 'user', content: 'Say hello' }];
	const body = {
		'chat/completions': { messages },
		responses: { input: 'Say hello' },
		messages: { messages, max_tokens: 100 }
	}[route];
	return request.post(`${GATEWAY_URL}/v1/${route}`, {
		headers: { authorization: `Bearer ${token}` },
		data: { model, stream, ...body }
	});
}

/** Waits for the status, as long as a configuration change may take to reach the gateway. */
export async function expectStatus(request: APIRequestContext, token: string, status: number) {
	await expect
		.poll(async () => (await ask(request, token)).status(), { timeout: 3_000, intervals: [250] })
		.toBe(status);
}

/** The first call with a new token, which the gateway learns about a moment after it exists. */
export async function firstAnswer(
	request: APIRequestContext,
	token: string,
	options: Parameters<typeof ask>[2] = {}
) {
	let answer!: Awaited<ReturnType<typeof ask>>;
	await expect
		.poll(
			async () => {
				answer = await ask(request, token, options);
				return answer.status();
			},
			{ timeout: 3_000, intervals: [100, 200, 400] }
		)
		.toBe(200);
	return answer;
}

/** Picks an entry of one of the styled selects. */
export async function choose(page: Page, select: Locator, option: string | RegExp) {
	await select.click();
	await page.getByRole('option', { name: option }).click();
}

export async function createToken(page: Page, name: string, project = 'Default'): Promise<string> {
	await page.goto('/app/tokens?new=1');
	const dialog = page.getByRole('dialog', { name: 'New token' });
	await dialog.getByLabel('Name', { exact: true }).fill(name);
	// the field only exists once there is a second project
	const picker = dialog.getByLabel('Project', { exact: true });
	if (await picker.isVisible()) await choose(page, picker, project);
	await dialog.getByRole('button', { name: 'Create token' }).click();
	const secret = page.getByRole('textbox', { name: `Token ${name}` });
	await expect(secret).toBeVisible();
	const token = (await secret.innerText()).trim();
	await page.getByRole('button', { name: 'Done' }).click();
	return token;
}

/** Fills the connect dialog after "Custom" was chosen, and waits for the passing test. */
export async function connectCustom(page: Page, label: string, path: string, responses = false) {
	const dialog = page.getByRole('dialog', { name: /^Connect Custom/ });
	await dialog.getByLabel('Address').fill(`${MOCK_URL}${path}`);
	await dialog.getByLabel('API key', { exact: true }).fill(MOCK_KEY);
	// a second connection of a provider asks for the label outside "Advanced"
	const name = dialog.getByLabel('Label', { exact: true });
	if (!(await name.isVisible())) await dialog.getByRole('button', { name: /^Advanced/ }).click();
	await name.fill(label);
	if (responses) {
		const advanced = dialog.getByRole('button', { name: /^Advanced/ });
		if ((await advanced.getAttribute('aria-expanded')) !== 'true') await advanced.click();
		await dialog.getByRole('switch', { name: /Responses API/ }).click();
	}
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await expect(dialog.getByText(`${label} works.`)).toBeVisible();
	await dialog.getByRole('button', { name: 'Done' }).click();
}

export async function addConnection(page: Page, label: string, path: string, responses = false) {
	await page.goto('/app/connections?new=1');
	await page
		.getByRole('dialog')
		.getByRole('button', { name: /^Custom/ })
		.click();
	await connectCustom(page, label, path, responses);
}

/** The row of a table that holds all of the texts. */
export function row(page: Page, ...texts: (string | RegExp)[]) {
	return texts.reduce((rows, text) => rows.filter({ hasText: text }), page.getByRole('row'));
}

export const consoleUrl = (path: string) => `${CONSOLE_URL}${path}`;

/** Collects what the browser reports as broken; assert that it stays empty. */
export function collectErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(`${page.url()}: ${message.text()}`);
	});
	page.on('pageerror', (error) => errors.push(`${page.url()}: ${error.message}`));
	return errors;
}
