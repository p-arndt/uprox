import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, shellLink, signInAdmin, uniqueSuffix } from './helpers';
import { inviteAndJoin, type JoinedMember } from './member-helpers';
import { apiCreateProject, selectOption } from './token-helpers';

/**
 * Teams end to end. An Org admin creates a team, makes a member its team admin
 * and moves a project into it. That member then sees the reduced nav, manages
 * the team, and gets 404 on the Org-admin pages. Serial: the steps share one team.
 */

test.describe.configure({ mode: 'serial' });

const suffix = uniqueSuffix();
const teamName = `Platform ${suffix}`;
const projectName = `Checkout ${suffix}`;

let adminPage: Page;
let member: JoinedMember;
let teamId: string;
let adminErrors: string[];
let memberErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
	adminPage = await browser.newPage();
	adminErrors = collectPageErrors(adminPage);
	await signInAdmin(adminPage);
	member = await inviteAndJoin(adminPage, browser);
	memberErrors = collectPageErrors(member.page);
});

test.afterAll(async () => {
	await member?.context.close();
	await adminPage?.close();
});

test.afterEach(() => {
	expect(adminErrors, 'admin browser console errors').toEqual([]);
	expect(memberErrors, 'member browser console errors').toEqual([]);
});

test('an admin creates a team from the teams page', async () => {
	await adminPage.goto('/app/teams');
	await adminPage.getByRole('button', { name: 'New team' }).click();
	const dialog = adminPage.getByRole('dialog', { name: 'Create team' });
	await dialog.getByLabel('Name').fill(teamName);
	await dialog.getByRole('button', { name: 'Create team' }).click();

	// a new team opens on its own page, where its members and limits go
	await adminPage.waitForURL(/\/app\/teams\/[0-9a-f-]{36}$/);
	teamId = new URL(adminPage.url()).pathname.split('/').pop() ?? '';
	await expect(adminPage.getByRole('heading', { name: teamName, exact: true })).toBeVisible();
	await adminPage.goto('/app/teams');
	await expect(adminPage.getByRole('link', { name: teamName, exact: true })).toBeVisible();
});

test('an admin adds a member to the team as team admin', async () => {
	await adminPage.goto(`/app/teams/${teamId}`);
	await adminPage.getByRole('button', { name: 'Add member' }).click();
	const dialog = adminPage.getByRole('dialog', { name: 'Add member' });
	await selectOption(
		adminPage,
		dialog.locator('#add-member-user'),
		`${member.user.name} (${member.user.email})`
	);
	await selectOption(adminPage, dialog.locator('#add-member-role'), 'Team admin');
	await dialog.getByRole('button', { name: 'Add to team' }).click();

	await expect(adminPage.getByText('Member added to the team')).toBeVisible();
	const row = adminPage.getByRole('row').filter({ hasText: member.user.email });
	await expect(row).toContainText('Team admin');
});

test('a project moves into the team from its edit form', async () => {
	const project = await apiCreateProject(adminPage, projectName);
	await adminPage.goto(`/app/projects/${project.id}`);
	await adminPage.getByRole('button', { name: 'Edit', exact: true }).click();
	const dialog = adminPage.getByRole('dialog', { name: 'Edit project' });
	await selectOption(adminPage, dialog.locator('[id$="-teamId"]'), teamName);
	await dialog.getByRole('button', { name: 'Save changes' }).click();
	await expect(dialog).toBeHidden();

	await adminPage.goto(`/app/teams/${teamId}`);
	await expect(adminPage.getByRole('link', { name: projectName, exact: true })).toBeVisible();
});

test('a member sees only the reduced nav, with the team in it', async () => {
	const { page } = member;
	await page.goto('/app/teams');
	await expect(page.getByRole('link', { name: teamName, exact: true })).toBeVisible();

	const platform = await shellLink(page, 'Platform', 'Models');
	await expect(platform).toBeVisible();
	const platformNav = page.getByRole('navigation', { name: 'Platform', exact: true });
	await expect(platformNav.getByRole('link')).toHaveCount(1);
	await shellLink(page, 'Workspace', 'Teams');
	const workspaceNav = page.getByRole('navigation', { name: 'Workspace', exact: true });
	await expect(workspaceNav.getByRole('link')).toHaveCount(1);
	await expect(workspaceNav.getByRole('link', { name: 'Teams' })).toBeVisible();

	// the palette lists the same pages as the dock
	await page.getByRole('button', { name: 'Jump to a page' }).click();
	await expect(page.getByPlaceholder('Jump to a page…')).toBeVisible();
	for (const label of ['Models', 'Teams']) {
		await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
	}
	for (const label of ['Providers', 'Templates', 'Members', 'Settings']) {
		await expect(page.getByRole('option', { name: label, exact: true })).toHaveCount(0);
	}
	await page.keyboard.press('Escape');
});

test('the member runs the team as its admin, and Org-admin pages answer 404', async () => {
	const { page } = member;
	await page.goto(`/app/teams/${teamId}`);
	await expect(page.getByRole('heading', { name: teamName, exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add member' })).toBeVisible();
	// deleting a team is an Org-admin decision, so the member does not see it
	await expect(page.getByRole('button', { name: 'Delete team' })).toHaveCount(0);

	// the request API keeps the browser console free of expected 404s
	for (const path of ['/app/providers', '/app/templates', '/app/members', '/app/settings']) {
		expect((await page.request.get(path)).status(), path).toBe(404);
	}
	expect((await page.request.get('/api/providers')).status()).toBe(404);
	expect((await page.request.get('/api/templates')).status()).toBe(404);
});

test('the member issues a test token in their own sandbox', async () => {
	const { page } = member;
	const name = `sandbox-${suffix}`;
	await page.goto('/app/tokens');
	await page.getByRole('button', { name: '+ New token' }).first().click();
	const dialog = page.getByRole('dialog', { name: 'Create machine token' });
	await dialog.getByLabel('Token name').fill(name);
	await selectOption(page, dialog.locator('#create-team'), 'My sandbox');
	await dialog.getByRole('button', { name: 'Create token' }).click();
	await expect(dialog).toBeHidden();
	const reveal = page.getByRole('dialog', { name: 'Token created' });
	await expect(reveal.getByText(/^uprox_live_/)).toBeVisible();
	await reveal.getByRole('button', { name: "I've copied it" }).click();

	// the sandbox is the member's own project, and its token expires by default
	const res = await page.request.get('/api/tokens');
	const created = (await res.json()).find((t: { name: string }) => t.name === name);
	expect(created.projectName).toMatch(/'s sandbox$/);
	expect(new Date(created.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
});
