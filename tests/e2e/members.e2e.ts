import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, shellLink, signInAdmin } from './helpers';
import { inviteAndJoin, setMemberPermissions, type JoinedMember } from './member-helpers';

/**
 * Members, roles and what a plain member may do. One invited member is shared
 * by the whole file (serial): joining costs a sign-up, and the later tests
 * depend on the earlier ones leaving the member a plain member until the
 * promotion test and still present until the removal test.
 */

test.describe.configure({ mode: 'serial' });

let member: JoinedMember;
let adminPage: Page;
let errors: string[];
let memberErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
	adminPage = await browser.newPage();
	errors = collectPageErrors(adminPage);
	await signInAdmin(adminPage);
	member = await inviteAndJoin(adminPage, browser);
	memberErrors = collectPageErrors(member.page);
});

test.afterAll(async () => {
	await member?.context.close();
	await adminPage?.close();
});

test.afterEach(() => {
	expect(errors, 'admin browser console errors').toEqual([]);
	expect(memberErrors, 'member browser console errors').toEqual([]);
});

test.describe('members and roles', () => {
	test('the invited member appears in the list and the invitation is used up', async () => {
		await adminPage.goto('/app/members');
		const row = adminPage.getByRole('row').filter({ hasText: member.user.email });
		await expect(row).toHaveCount(1);
		await expect(row.getByRole('button', { name: `Role of ${member.user.name}` })).toHaveText(
			'Member'
		);
		// accepted, so no longer pending
		await expect(
			adminPage.getByRole('button', { name: `Copy invite link for ${member.user.email}` })
		).toHaveCount(0);
	});

	test('a member is kept out of Members and Settings, which answer 404', async () => {
		// hidden, not locked: the API request keeps the console free of 404 noise
		for (const path of ['/app/members', '/app/settings']) {
			const res = await member.page.request.get(path);
			expect(res.status(), path).toBe(404);
		}
		await member.page.goto('/app/projects');
		await expect(await shellLink(member.page, 'Build', 'Projects')).toBeVisible();
		// the admin still gets the Members page
		await adminPage.goto('/app/members');
		await expect(adminPage.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
	});

	test('members gain the project create button only when their team lets them manage', async () => {
		const { page } = member;
		const newProject = page.getByRole('button', { name: 'New project' }).first();
		const newToken = page.getByRole('button', { name: 'New token' }).first();

		await page.goto('/app/projects');
		await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
		await expect(newProject).toHaveCount(0);
		// tokens are always creatable: without team rights they go to the member's sandbox
		await page.goto('/app/tokens');
		await expect(page.getByRole('heading', { name: 'Tokens', exact: true })).toBeVisible();
		await expect(newToken).toBeVisible();

		await setMemberPermissions(adminPage, { tokens: true, projects: true });
		try {
			await page.goto('/app/projects');
			await expect(newProject).toBeVisible();
			await page.goto('/app/tokens');
			await expect(newToken).toBeVisible();
		} finally {
			// members are read-only by default; the rest of the suite expects that
			await setMemberPermissions(adminPage, { tokens: false, projects: false });
		}

		await page.goto('/app/projects');
		await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
		await expect(newProject).toHaveCount(0);
	});

	test('promoting to admin asks first; cancel keeps the role, confirm applies it', async () => {
		await adminPage.goto('/app/members');
		const select = adminPage.getByRole('button', { name: `Role of ${member.user.name}` });
		const confirm = adminPage.getByRole('alertdialog');

		await select.click();
		await adminPage.getByRole('option', { name: 'Admin', exact: true }).click();
		await expect(confirm).toBeVisible();
		await expect(confirm).toContainText(`Make ${member.user.name} an admin?`);
		await confirm.getByRole('button', { name: 'Cancel' }).click();
		await expect(confirm).toHaveCount(0);
		await expect(select).toHaveText('Member');
		// nothing was saved: a reload still shows the member role
		await adminPage.reload();
		await expect(select).toHaveText('Member');

		await select.click();
		await adminPage.getByRole('option', { name: 'Admin', exact: true }).click();
		await confirm.getByRole('button', { name: 'Make admin' }).click();
		await expect(adminPage.getByText('Role updated to Admin')).toBeVisible();
		await adminPage.reload();
		await expect(select).toHaveText('Admin');

		// the promoted member now manages members and settings
		await member.page.goto('/app/members');
		await expect(await shellLink(member.page, 'Workspace', 'Members')).toBeVisible();
		await expect(member.page.getByRole('button', { name: 'Invite member' })).toBeVisible();
	});

	test('removing a member confirms and names them', async () => {
		await adminPage.goto('/app/members');
		await adminPage.getByRole('button', { name: `Actions for ${member.user.name}` }).click();
		await adminPage.getByRole('menuitem', { name: 'Remove member' }).click();
		const confirm = adminPage.getByRole('alertdialog');
		await expect(confirm).toContainText(`Remove ${member.user.name}?`);
		await confirm.getByRole('button', { name: 'Remove member' }).click();

		await expect(adminPage.getByText(`Removed ${member.user.name}`)).toBeVisible();
		await expect(adminPage.getByRole('row').filter({ hasText: member.user.email })).toHaveCount(0);
	});
});
