/**
 * Personal sandboxes against real SQL: created once per user, visible only to
 * their owner and Org admins, and a sandbox token can be promoted into a team's
 * environment without losing its secret.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, machineToken, project, teamMember, user } from '#lib/server/db/schema.ts';
import { visibilityOf, type Actor } from '#lib/permissions.ts';
import { ensureSandbox } from '#lib/server/sandbox.ts';
import { updateSettings, invalidateSettingsCache } from '#lib/server/settings.ts';
import { createProject, listProjects } from '#lib/server/projects.ts';
import { createTeam } from '#lib/server/teams.ts';
import {
	createToken,
	getToken,
	promoteToken,
	TokenPromoteError
} from '#lib/server/tokens-admin.ts';
import { ORG_ADMIN } from './fixtures.ts';

const OWNER_ID = '00000000-0000-0000-0000-0000000000c1';
const OTHER_ID = '00000000-0000-0000-0000-0000000000c2';
const DAY_MS = 86_400_000;

describe('personal sandboxes (real SQL)', () => {
	let teamId: string;
	let owner: Actor;
	let other: Actor;

	beforeEach(async () => {
		await db.execute(sql`delete from project where type = 'sandbox' or owner_user_id is not null`);
		await db.execute(sql`delete from machine_token`);
		await db
			.insert(user)
			.values([
				{ id: OWNER_ID, name: 'Owner Member', email: 'sandbox-owner@example.com', role: 'member' },
				{ id: OTHER_ID, name: 'Other Member', email: 'sandbox-other@example.com', role: 'member' }
			])
			.onConflictDoNothing();
		teamId = (await createTeam({ name: `Sandbox team ${crypto.randomUUID()}` })).id;
		await db
			.insert(teamMember)
			.values({ teamId, userId: OWNER_ID, role: 'member' })
			.onConflictDoNothing();
		owner = {
			userId: OWNER_ID,
			role: 'member',
			teams: [
				{ teamId, role: 'member', membersCanCreateTokens: true, membersCanManageProjects: false }
			]
		};
		other = { userId: OTHER_ID, role: 'member', teams: [] };
		await updateSettings({ sandboxEnabled: true, sandboxTokenTtlDays: 7 });
	});

	it('creates the sandbox once, with its default environment and budget', async () => {
		const first = await ensureSandbox(OWNER_ID);
		const second = await ensureSandbox(OWNER_ID);
		expect(second).toEqual(first);

		const rows = await db.select().from(project).where(eq(project.ownerUserId, OWNER_ID));
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ type: 'sandbox', teamId: null });
		expect(Number(rows[0]!.monthlyBudgetUsd)).toBe(10);

		const envs = await db
			.select()
			.from(environment)
			.where(eq(environment.projectId, first.projectId));
		expect(envs).toEqual([expect.objectContaining({ name: 'sandbox', isDefault: true })]);
	});

	it('refuses new sandboxes while they are turned off, and keeps the existing one', async () => {
		const before = await ensureSandbox(OWNER_ID);
		await updateSettings({ sandboxEnabled: false });
		invalidateSettingsCache();
		await expect(ensureSandbox(OWNER_ID)).rejects.toMatchObject({ status: 403 });
		await updateSettings({ sandboxEnabled: true });
		expect((await ensureSandbox(OWNER_ID)).projectId).toBe(before.projectId);
	});

	it('shows a sandbox to its owner and Org admins only', async () => {
		const sandbox = (await ensureSandbox(OWNER_ID)).projectId;
		const token = (await createToken(owner, { name: 'try-it', sandbox: true })).token;

		expect((await listProjects(visibilityOf(owner))).map((p) => p.id)).toContain(sandbox);
		expect((await listProjects(visibilityOf(other))).map((p) => p.id)).not.toContain(sandbox);
		expect((await listProjects(visibilityOf(ORG_ADMIN as Actor))).map((p) => p.id)).toContain(
			sandbox
		);

		expect(await getToken(token.id, visibilityOf(owner))).not.toBeNull();
		expect(await getToken(token.id, visibilityOf(other))).toBeNull();
		expect(await getToken(token.id, visibilityOf(ORG_ADMIN as Actor))).not.toBeNull();
	});

	it('gives a sandbox token the sandbox lifetime by default', async () => {
		const { token } = await createToken(owner, { name: 'lifetime', sandbox: true });
		const days = (token.expiresAt!.getTime() - Date.now()) / DAY_MS;
		expect(days).toBeGreaterThan(6.9);
		expect(days).toBeLessThanOrEqual(7);
		await expect(
			createToken(owner, { name: 'forever', sandbox: true, expiresAt: null })
		).rejects.toThrow(/expire within 7 days/);
	});

	it('promotes a sandbox token into a team environment, keeping its secret and expiry', async () => {
		const { token } = await createToken(owner, { name: 'promote-me', sandbox: true });
		const target = await createProject({ name: `promo-${crypto.randomUUID()}`, teamId });
		const [env] = await db
			.select({ id: environment.id })
			.from(environment)
			.where(eq(environment.projectId, target.id));

		const moved = await promoteToken(owner, token.id, env!.id);

		expect(moved).toMatchObject({
			projectId: target.id,
			environmentId: env!.id,
			hashedToken: token.hashedToken,
			expiresAt: token.expiresAt
		});
		const [stored] = await db.select().from(machineToken).where(eq(machineToken.id, token.id));
		expect(stored?.projectId).toBe(target.id);
	});

	it('refuses to promote a token that is not in a sandbox', async () => {
		const target = await createProject({ name: `plain-${crypto.randomUUID()}`, teamId });
		const { token } = await createToken(owner, { name: 'team-token', projectId: target.id });
		const [env] = await db
			.select({ id: environment.id })
			.from(environment)
			.where(eq(environment.projectId, target.id));
		await expect(promoteToken(owner, token.id, env!.id)).rejects.toBeInstanceOf(TokenPromoteError);
	});
});
