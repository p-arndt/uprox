import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, signInAdmin, uniqueSuffix } from './helpers';
import { MOCK_MODEL, mockReply } from './mock-upstream';
import { chat, createMockProviderKey, createMockProject, createToken } from './gateway-helpers';

/**
 * The gateway end to end against the local mock upstream (see mock-upstream.ts):
 * a provider key, a project and a machine token are set up, `/v1` is called
 * with the token like an SDK would, and the traffic shows up on the dashboard.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

/** The audit log rows matching a search, newest first. */
async function auditRows(page: Page, params: Record<string, string>) {
	await page.goto(`/app/audit?${new URLSearchParams(params)}`);
	await expect(page.getByRole('heading', { name: 'Requests' })).toBeVisible();
	return page.getByRole('row').filter({ has: page.getByRole('cell') });
}

test('a token created in the dashboard proxies chat completions to the upstream', async ({
	page,
	request
}) => {
	const suffix = uniqueSuffix();
	const secretId = await createMockProviderKey(page, `mock-${suffix}`);
	const project = await createMockProject(page, secretId);
	const tokenName = `gateway-${suffix}`;

	// issue the token through the dashboard, the way an operator would
	await page.goto('/app/tokens');
	await page.getByRole('button', { name: '+ New token' }).first().click();
	const create = page.getByRole('dialog', { name: 'Create machine token' });
	await create.getByLabel('Token name').fill(tokenName);
	await create.getByRole('combobox').click();
	await page.getByPlaceholder('Search projects…').fill(project.name);
	await page.getByRole('option', { name: project.name }).click();
	await expect(create.getByRole('combobox')).toHaveText(project.name);
	await create.getByRole('button', { name: 'Create token' }).click();

	// the reveal dialog's title depends on the instance's re-copy default
	const reveal = page.getByRole('dialog', { name: /^Token (created|secret)$/ });
	const secret = (await reveal.getByText(/^uprox_live_/).textContent())?.trim() ?? '';
	expect(secret).toMatch(/^uprox_live_/);
	await reveal.getByRole('button', { name: /^(Done|I've copied it)$/ }).click();
	await expect(reveal).toBeHidden();

	// buffered: the mock's completion comes back unchanged
	const prompt = `hello ${suffix}`;
	const res = await chat(request, secret, prompt);
	expect(res.status()).toBe(200);
	const body = (await res.json()) as {
		model: string;
		choices: { message: { content: string } }[];
		usage: { total_tokens: number };
	};
	expect(body.model).toBe(MOCK_MODEL);
	expect(body.choices[0]?.message.content).toBe(mockReply(prompt));
	expect(body.usage.total_tokens).toBe(19);

	// streamed: the SSE body is relayed chunk for chunk
	const streamed = await chat(request, secret, `${prompt} (stream)`, { stream: true });
	expect(streamed.status()).toBe(200);
	expect(streamed.headers()['content-type']).toContain('text/event-stream');
	const sse = await streamed.text();
	expect(sse).toContain(JSON.stringify(mockReply(`${prompt} (stream)`)));
	expect(sse).toContain('data: [DONE]');

	// both requests land in the audit log under the token, as successes
	const rows = await auditRows(page, { q: tokenName, kind: 'gateway' });
	await expect(rows).toHaveCount(2);
	for (const row of await rows.all()) {
		await expect(row).toContainText('Chat request');
		await expect(row).toContainText('200');
		await expect(row).toContainText(tokenName);
		await expect(row).toContainText(project.name);
		// the provider is shown as a muted prefix of the model
		await expect(row).toContainText(`ollama · ${MOCK_MODEL}`);
	}

	// and on the costs page, narrowed to this project; fresh=1 skips the
	// page's query cache, which may predate the traffic
	await page.goto(`/app/usage?range=last-24h&group=project&f=project:${project.id}&fresh=1`);
	await expect(page.getByRole('heading', { name: 'Costs' })).toBeVisible();
	await expect(page.getByRole('link', { name: project.name, exact: true })).toBeVisible();
	await expect(page.locator('div:has(> p:text-is("Requests")) > div > p').first()).toHaveText('2');
});

test('the gateway rejects bad tokens and audits template denials', async ({ page, request }) => {
	const suffix = uniqueSuffix();
	const secretId = await createMockProviderKey(page, `mock-${suffix}`);
	const project = await createMockProject(page, secretId);

	// a working token first, so every denial below is down to the token alone
	const good = await createToken(page, { name: `ok-${suffix}`, projectId: project.id });
	expect((await chat(request, good.token, 'baseline')).status()).toBe(200);

	// unknown token: rejected before any token or project is known, so not audited
	const unknown = await chat(request, 'uprox_live_notarealtokenatall', 'hi');
	expect(unknown.status()).toBe(401);
	expect(await unknown.json()).toMatchObject({ error: { type: 'authentication_error' } });

	// a missing header is the same 401
	const missing = await request.post('/v1/chat/completions', {
		data: { model: MOCK_MODEL, messages: [{ role: 'user', content: 'hi' }] }
	});
	expect(missing.status()).toBe(401);

	// revoked token: worked a moment ago, then stops at once
	const revoked = await createToken(page, { name: `revoked-${suffix}`, projectId: project.id });
	expect((await chat(request, revoked.token, 'before revoke')).status()).toBe(200);
	const del = await page.request.delete(`/api/tokens/${revoked.id}`);
	expect(del.status()).toBe(200);
	const afterRevoke = await chat(request, revoked.token, 'after revoke');
	expect(afterRevoke.status()).toBe(401);
	expect(await afterRevoke.json()).toMatchObject({
		error: { message: 'Invalid or revoked API key' }
	});

	// endpoint access without chat
	const embedOnly = await createToken(page, {
		name: `denied-scope-${suffix}`,
		projectId: project.id,
		scopes: ['embeddings', 'models']
	});
	const scopeDenied = await chat(request, embedOnly.token, 'hi');
	expect(scopeDenied.status()).toBe(403);
	expect(((await scopeDenied.json()) as { error: { message: string } }).error.message).toContain(
		'token is not scoped for "chat"'
	);

	// a model outside the token's allowlist
	const narrow = await createToken(page, {
		name: `denied-model-${suffix}`,
		projectId: project.id,
		allowedModels: ['other-model-*']
	});
	const modelDenied = await chat(request, narrow.token, 'hi');
	expect(modelDenied.status()).toBe(403);
	expect(((await modelDenied.json()) as { error: { message: string } }).error.message).toContain(
		`model "${MOCK_MODEL}" is not allowed`
	);
	// the allowlist admits matching names, so the denial is about the model only
	expect((await chat(request, narrow.token, 'hi', { model: 'other-model-1' })).status()).toBe(200);

	// Each template denial is gateway traffic in the audit log: found by its token
	// under the "Denied" filter, labelled like the request and attributed to it.
	for (const [token, reason] of [
		[embedOnly.name, 'token is not scoped for "chat"'],
		[narrow.name, `model "${MOCK_MODEL}" is not allowed`]
	] as const) {
		const rows = await auditRows(page, { q: token, status: 'denied' });
		await expect(rows).toHaveCount(1);
		await expect(rows).toContainText('Chat request');
		await expect(rows).toContainText(token);
		await expect(rows).toContainText('403');
		await expect(rows).toContainText(project.name);
		await expect(rows).toContainText(MOCK_MODEL);
		// the reason is shown under the action
		await expect(rows).toContainText(reason);
	}

	// all of this project's denials, and none of its successful calls
	const denied = await auditRows(page, { q: project.name, status: 'denied' });
	await expect(denied).toHaveCount(2);
	await expect(denied.filter({ hasText: '200' })).toHaveCount(0);
});
