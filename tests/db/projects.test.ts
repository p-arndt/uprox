import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken } from '#lib/server/db/schema.ts';
import { checkBudget, currentSpend } from '#lib/server/budget.ts';
import { createEnvironment, getDefaultEnvironment } from '#lib/server/environments.ts';
import { createTeam } from '#lib/server/teams.ts';
import {
	countActiveTokensByProject,
	createProject,
	deleteProject,
	getOrCreateDefaultProject,
	listProjectTokens,
	projectNameTaken
} from '#lib/server/projects.ts';
import { defaultEnvironment, defaultTeamId } from './fixtures.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
let seq = 0;

function addToken(projectId: string, overrides: Partial<typeof machineToken.$inferInsert> = {}) {
	seq++;
	return db
		.insert(machineToken)
		.values({
			projectId,
			environmentId: defaultEnvironment(projectId),
			name: `token-${seq}`,
			display: `uprox_live_${seq}…`,
			hashedToken: `hash-${seq}`,
			...overrides
		})
		.returning();
}

describe('project token queries (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from machine_token`);
		await db.execute(sql`delete from project`);
	});

	it('counts only active tokens, grouped per project', async () => {
		const a = await createProject({ teamId: await defaultTeamId(), name: 'a' });
		const b = await createProject({ teamId: await defaultTeamId(), name: 'b' });
		const empty = await createProject({ teamId: await defaultTeamId(), name: 'empty' });
		await addToken(a!.id);
		await addToken(a!.id, { expiresAt: new Date(Date.now() + DAY_MS) });
		await addToken(a!.id, { revokedAt: new Date() });
		await addToken(a!.id, { expiresAt: new Date(Date.now() - DAY_MS) });
		await addToken(b!.id);

		const counts = await countActiveTokensByProject(null);

		expect(counts).toEqual({ [a!.id]: 2, [b!.id]: 1 });
		expect(counts[empty!.id]).toBeUndefined();
	});

	it('drops a deleted project to zero active tokens', async () => {
		const s = await createProject({ teamId: await defaultTeamId(), name: 'retired' });
		await addToken(s!.id);
		await deleteProject(s!.id);

		expect(await countActiveTokensByProject(null)).toEqual({});
	});

	it('lists every token of the project, newest first, without secrets', async () => {
		const s = await createProject({ teamId: await defaultTeamId(), name: 'svc' });
		const other = await createProject({ teamId: await defaultTeamId(), name: 'other' });
		await addToken(s!.id, { name: 'old', createdAt: new Date(Date.now() - 2 * DAY_MS) });
		await addToken(s!.id, { name: 'revoked', revokedAt: new Date(), createdAt: new Date() });
		await addToken(s!.id, {
			name: 'expired',
			expiresAt: new Date(Date.now() - DAY_MS),
			createdAt: new Date(Date.now() - DAY_MS)
		});
		await addToken(other!.id, { name: 'foreign' });

		const tokens = await listProjectTokens(s!.id);

		expect(tokens.map((t) => t.name)).toEqual(['revoked', 'expired', 'old']);
		expect(tokens[0]).not.toHaveProperty('hashedToken');
		expect(tokens[0]).not.toHaveProperty('encryptedToken');
		expect(tokens[2]).toMatchObject({ lastUsedAt: null, revokedAt: null, expiresAt: null });
	});

	it('names the Default project as a catch-all project', async () => {
		const s = await getOrCreateDefaultProject(await defaultTeamId());
		expect(s!.description).toBe('Catch-all project for tokens created without one.');
	});
});

describe('projectNameTaken (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from machine_token`);
		await db.execute(sql`delete from project`);
	});

	it('matches live projects case-insensitively, ignoring the one being renamed', async () => {
		const billing = await createProject({ teamId: await defaultTeamId(), name: 'Billing' });
		expect(await projectNameTaken('billing')).toBe(true);
		expect(await projectNameTaken(' BILLING ')).toBe(true);
		expect(await projectNameTaken('Billing', billing!.id)).toBe(false);
		expect(await projectNameTaken('other')).toBe(false);
	});

	it('frees the name once the project is deleted', async () => {
		const old = await createProject({ teamId: await defaultTeamId(), name: 'legacy' });
		await deleteProject(old!.id);
		expect(await projectNameTaken('legacy')).toBe(false);
	});
});

describe('environment budget pool (real SQL)', () => {
	it('sums spend per environment, so one stage cannot draw on another', async () => {
		const project = await createProject({ teamId: await defaultTeamId(), name: `budget-${crypto.randomUUID()}` });
		const production = (await getDefaultEnvironment(project!.id))!;
		const staging = await createEnvironment(project!.id, { name: 'staging' });
		await db.insert(auditLog).values([
			{
				projectId: project!.id,
				environmentId: production.id,
				action: 'gateway.chat',
				status: 'ok',
				costUsd: '6'
			},
			{
				projectId: project!.id,
				environmentId: staging.id,
				action: 'gateway.chat',
				status: 'ok',
				costUsd: '3'
			}
		]);

		expect((await currentSpend('environment', staging.id)).monthlySpent).toBe(3);
		// staging's $3 is over its $2 ceiling, while production's $6 is still under $10
		expect(
			await checkBudget('environment', staging.id, { dailyBudgetUsd: 0, monthlyBudgetUsd: 2 })
		).toMatchObject({ ok: false });
		expect(
			await checkBudget('environment', production.id, { dailyBudgetUsd: 0, monthlyBudgetUsd: 10 })
		).toEqual({ ok: true });
	});
});

describe('team budget pool (real SQL)', () => {
	it('sums spend across all of a team\'s projects, and leaves other teams alone', async () => {
		const team = await createTeam({ name: `budget-${crypto.randomUUID()}`, monthlyBudgetUsd: 2 });
		const other = await createTeam({ name: `other-${crypto.randomUUID()}` });
		const one = await createProject({ name: `one-${crypto.randomUUID()}`, teamId: team.id });
		const two = await createProject({ name: `two-${crypto.randomUUID()}`, teamId: team.id });
		await db.insert(auditLog).values([
			{ projectId: one.id, teamId: team.id, action: 'gateway.chat', status: 'ok', costUsd: '1.5' },
			{ projectId: two.id, teamId: team.id, action: 'gateway.chat', status: 'ok', costUsd: '1.5' }
		]);

		// $1.50 in each project, $3 for the team: over its $2 ceiling, though neither project is
		expect((await currentSpend('team', team.id)).monthlySpent).toBe(3);
		expect(
			await checkBudget('team', team.id, { dailyBudgetUsd: 0, monthlyBudgetUsd: 2 })
		).toMatchObject({ ok: false });
		expect(
			await checkBudget('team', other.id, { dailyBudgetUsd: 0, monthlyBudgetUsd: 2 })
		).toEqual({ ok: true });
	});
});
