import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken } from '#lib/server/db/schema.ts';
import { createProject, deleteProject } from '#lib/server/projects.ts';
import { invalidateSettingsCache, updateSettings } from '#lib/server/settings.ts';
import { shellSummary } from '#lib/server/shell.ts';
import { defaultEnvironment, defaultTeamId } from './fixtures.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
let seq = 0;

function addToken(projectId: string, overrides: Partial<typeof machineToken.$inferInsert> = {}) {
	seq++;
	return db.insert(machineToken).values({
		projectId,
		environmentId: defaultEnvironment(projectId),
		name: `token-${seq}`,
		display: `uprox_live_${seq}…`,
		hashedToken: `hash-${seq}`,
		...overrides
	});
}

function addSpend(projectId: string, costUsd: number) {
	return db
		.insert(auditLog)
		.values({ projectId, action: 'gateway.chat', status: 'allow', costUsd: String(costUsd) });
}

async function resetBudgets() {
	await updateSettings({
		dailyBudgetUsd: null,
		monthlyBudgetUsd: null,
		budgetAlertThresholdPct: 80
	});
	invalidateSettingsCache();
}

describe('shellSummary (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from audit_log`);
		await db.execute(sql`delete from machine_token`);
		await db.execute(sql`delete from project`);
		await resetBudgets();
	});

	it('reports zero counts and no budget on a fresh instance', async () => {
		expect(await shellSummary(null)).toEqual({
			counts: { projects: 0, tokens: 0 },
			budget: null,
			projects: [],
			attention: { expiringTokens: 0 }
		});
	});

	it('counts tokens expiring within seven days, not later or already expired', async () => {
		const project = (await createProject({ teamId: await defaultTeamId(), name: 'expiring-host' }))!;
		await addToken(project.id, { expiresAt: new Date(Date.now() + 3 * DAY_MS) });
		await addToken(project.id, { expiresAt: new Date(Date.now() + 30 * DAY_MS) });
		await addToken(project.id, { expiresAt: new Date(Date.now() - DAY_MS) });
		await addToken(project.id);
		await addToken(project.id, {
			expiresAt: new Date(Date.now() + DAY_MS),
			revokedAt: new Date()
		});

		expect((await shellSummary(null)).attention.expiringTokens).toBe(1);
	});

	it('lists live projects by this month of spend, busiest first, ties by name', async () => {
		const quiet = (await createProject({ teamId: await defaultTeamId(), name: 'quiet' }))!;
		const busy = (await createProject({ teamId: await defaultTeamId(), name: 'busy' }))!;
		const alpha = (await createProject({ teamId: await defaultTeamId(), name: 'alpha' }))!;
		const gone = (await createProject({ teamId: await defaultTeamId(), name: 'gone' }))!;
		await deleteProject(gone.id);

		await db.insert(auditLog).values([
			{ projectId: busy.id, action: 'gateway.chat', status: 'allow', costUsd: '4.5' },
			{ projectId: quiet.id, action: 'gateway.chat', status: 'allow', costUsd: '0.5' },
			// spend from a previous month must not reorder the list
			{
				projectId: alpha.id,
				environmentId: defaultEnvironment(alpha.id),
				action: 'gateway.chat',
				status: 'allow',
				costUsd: '99',
				createdAt: new Date(Date.UTC(2001, 0, 15))
			}
		]);

		const { projects } = await shellSummary(null);
		expect(projects.map((p) => p.name)).toEqual(['busy', 'quiet', 'alpha']);
		expect(projects[0]).toEqual({ id: busy.id, name: 'busy' });
	});

	it('caps the project list at five', async () => {
		for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) {
			await createProject({ teamId: await defaultTeamId(), name: `many-${name}` });
		}

		expect((await shellSummary(null)).projects).toHaveLength(5);
	});

	it('counts only live projects', async () => {
		await createProject({ teamId: await defaultTeamId(), name: 'alpha' });
		const gone = (await createProject({ teamId: await defaultTeamId(), name: 'beta' }))!;
		await deleteProject(gone.id);

		expect((await shellSummary(null)).counts.projects).toBe(1);
	});

	it('counts only active tokens: not revoked and not expired', async () => {
		const project = (await createProject({ teamId: await defaultTeamId(), name: 'tokens-host' }))!;
		await addToken(project.id);
		await addToken(project.id, { expiresAt: new Date(Date.now() + 30 * DAY_MS) });
		await addToken(project.id, { expiresAt: new Date(Date.now() - DAY_MS) });
		await addToken(project.id, { revokedAt: new Date() });

		expect((await shellSummary(null)).counts.tokens).toBe(2);
	});

	it('shows a daily budget when only the daily ceiling is set', async () => {
		await updateSettings({ dailyBudgetUsd: 25 });
		invalidateSettingsCache();

		const { budget } = await shellSummary(null);
		expect(budget).toEqual({ window: 'daily', spentUsd: 0, budgetUsd: 25, level: 'ok' });
	});

	it('shows the monthly budget in preference to the daily one when both are set', async () => {
		await updateSettings({ dailyBudgetUsd: 25, monthlyBudgetUsd: 400 });
		invalidateSettingsCache();

		const { budget } = await shellSummary(null);
		expect(budget).toEqual({ window: 'monthly', spentUsd: 0, budgetUsd: 400, level: 'ok' });
	});

	it('levels the budget warn at the default 80% threshold and over at the ceiling', async () => {
		await updateSettings({ monthlyBudgetUsd: 100 });
		invalidateSettingsCache();
		const project = (await createProject({ teamId: await defaultTeamId(), name: 'level-host' }))!;

		await addSpend(project.id, 79.99);
		expect((await shellSummary(null)).budget?.level).toBe('ok');

		await addSpend(project.id, 0.01);
		expect((await shellSummary(null)).budget?.level).toBe('warn');

		await addSpend(project.id, 20);
		expect((await shellSummary(null)).budget).toEqual({
			window: 'monthly',
			spentUsd: 100,
			budgetUsd: 100,
			level: 'over'
		});
	});

	it('follows the configured alert threshold rather than a fixed 80%', async () => {
		await updateSettings({ monthlyBudgetUsd: 100, budgetAlertThresholdPct: 50 });
		invalidateSettingsCache();
		const project = (await createProject({ teamId: await defaultTeamId(), name: 'threshold-host' }))!;
		await addSpend(project.id, 60);

		expect((await shellSummary(null)).budget?.level).toBe('warn');
	});
});
