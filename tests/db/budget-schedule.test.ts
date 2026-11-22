import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, environment, machineToken } from '#lib/server/db/schema.ts';
import { createProject } from '#lib/server/projects.ts';
import { createTeam } from '#lib/server/teams.ts';
import { scopedBudgetRows } from '#lib/server/budget-status.ts';
import { defaultEnvironment } from './fixtures.ts';

// Fixed clock: 14.5 days into a 30-day month, so the forecast has a known answer.
const now = new Date('2026-11-15T12:00:00Z');
const NO_SCOPE = { teamId: null, projectId: null, environmentId: null };

describe('scopedBudgetRows (real SQL)', () => {
	let teamId: string;
	let otherTeamId: string;
	let projectId: string;
	let otherProjectId: string;
	let environmentId: string;
	let tokenId: string;

	beforeEach(async () => {
		await db.delete(auditLog);

		const team = await createTeam({ name: `Budget ${crypto.randomUUID()}`, monthlyBudgetUsd: 500 });
		teamId = team!.id;
		const other = await createTeam({
			name: `Budget ${crypto.randomUUID()}`,
			monthlyBudgetUsd: 300
		});
		otherTeamId = other!.id;

		const project = await createProject({
			teamId,
			name: `svc-${crypto.randomUUID()}`,
			dailyBudgetUsd: 50,
			monthlyBudgetUsd: 200
		});
		projectId = project!.id;
		const otherProject = await createProject({
			teamId: otherTeamId,
			name: `svc-${crypto.randomUUID()}`,
			dailyBudgetUsd: 10
		});
		otherProjectId = otherProject!.id;

		await db
			.update(environment)
			.set({ monthlyBudgetUsd: '100' })
			.where(eq(environment.projectId, projectId));
		const [env] = await db
			.select({ id: environment.id })
			.from(environment)
			.where(eq(environment.projectId, projectId));
		environmentId = env!.id;

		const [token] = await db
			.insert(machineToken)
			.values({
				projectId,
				environmentId: defaultEnvironment(projectId),
				name: 'ci-bot',
				display: 'uprox_live_x…',
				hashedToken: `hash-${crypto.randomUUID()}`,
				dailyBudgetUsd: '5'
			})
			.returning();
		tokenId = token!.id;

		// project P spends 3 x $4 without a token and $2 through the token: $14 in
		// total, all of it today, all of it in the team and environment
		const spend = (cost: number, extra: Partial<typeof auditLog.$inferInsert> = {}) => ({
			action: 'gateway.chat',
			status: 'ok',
			costUsd: String(cost),
			teamId,
			projectId,
			environmentId,
			createdAt: now,
			...extra
		});
		await db.insert(auditLog).values([spend(4), spend(4), spend(4), spend(2, { tokenId })]);
	});

	it('lists every level in scope, one row per window, with the spend and the ceiling', async () => {
		const rows = await scopedBudgetRows(null, NO_SCOPE, now);
		const kinds = new Set(rows.map((r) => r.kind));
		for (const kind of ['team', 'project', 'environment', 'token'] as const) {
			expect(kinds.has(kind), `a ${kind} row`).toBe(true);
		}

		const projectDaily = rows.find(
			(r) => r.kind === 'project' && r.id === projectId && r.cadence === 'daily'
		);
		expect(projectDaily).toMatchObject({ budgetUsd: 50, spentUsd: 14, forecastUsd: null });
		expect(projectDaily!.fraction).toBeCloseTo(0.28, 10);

		const projectMonthly = rows.find(
			(r) => r.kind === 'project' && r.id === projectId && r.cadence === 'monthly'
		);
		expect(projectMonthly).toMatchObject({ budgetUsd: 200, spentUsd: 14 });
		expect(projectMonthly!.fraction).toBeCloseTo(0.07, 10);
		// month-to-date pace: $14 over 14.5 of 30 days
		expect(projectMonthly!.forecastUsd).toBeCloseTo((14 * 30) / 14.5, 6);
		expect(projectMonthly!.resetsAt).toBe('2026-12-01T00:00:00.000Z');

		const tokenDaily = rows.find((r) => r.kind === 'token' && r.id === tokenId);
		expect(tokenDaily).toMatchObject({
			name: 'ci-bot',
			budgetUsd: 5,
			spentUsd: 2,
			cadence: 'daily'
		});
		expect(tokenDaily!.fraction).toBeCloseTo(0.4, 10);
		expect(tokenDaily!.resetsAt).toBe('2026-11-16T00:00:00.000Z');

		const envMonthly = rows.find((r) => r.kind === 'environment' && r.id === projectId);
		expect(envMonthly).toMatchObject({ budgetUsd: 100, spentUsd: 14, cadence: 'monthly' });
		expect(envMonthly!.forecastUsd).toBeCloseTo((14 * 30) / 14.5, 6);

		// most used first
		for (let i = 1; i < rows.length; i++) {
			expect(rows[i - 1]!.fraction).toBeGreaterThanOrEqual(rows[i]!.fraction);
		}
	});

	it('narrows to the scope: a project scope drops other projects and teams', async () => {
		const rows = await scopedBudgetRows(null, { ...NO_SCOPE, projectId }, now);
		const ids = new Set(rows.map((r) => r.id));
		expect(ids.has(otherProjectId)).toBe(false);
		expect(ids.has(otherTeamId)).toBe(false);
		// the project's own team stays in scope, as do its environment and token
		expect(ids.has(teamId)).toBe(true);
		expect(ids.has(tokenId)).toBe(true);
		expect(rows.some((r) => r.kind === 'instance')).toBe(false);
	});

	it('narrows to a team and to an environment', async () => {
		const byTeam = await scopedBudgetRows(null, { ...NO_SCOPE, teamId }, now);
		expect(byTeam.some((r) => r.id === otherTeamId || r.id === otherProjectId)).toBe(false);
		expect(byTeam.some((r) => r.kind === 'team' && r.id === teamId)).toBe(true);

		const byEnv = await scopedBudgetRows(null, { ...NO_SCOPE, projectId, environmentId }, now);
		expect(byEnv.filter((r) => r.kind === 'environment')).toHaveLength(1);
		expect(byEnv.find((r) => r.kind === 'token')?.id).toBe(tokenId);
	});
});
