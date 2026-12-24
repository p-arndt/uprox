import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { project, settings, spendCounter, team, token } from '#lib/server/db/schema.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import { createOwner, type Owner } from '../fixtures/traffic';

const ALL: Visibility = { all: true };
const now = new Date('2026-03-15T12:00:00Z');

let a: Owner;

beforeAll(async () => {
	a = await createOwner('a');
	await db
		.insert(settings)
		.values({ id: 1, monthlyBudgetUsd: '1000' })
		.onConflictDoUpdate({ target: settings.id, set: { monthlyBudgetUsd: '1000' } });
	await db.update(team).set({ dailyBudgetUsd: '50' }).where(eq(team.id, a.teamId));
	await db.update(project).set({ monthlyBudgetUsd: '100' }).where(eq(project.id, a.projectId));
	await db.update(token).set({ dailyBudgetUsd: '5' }).where(eq(token.id, a.tokenId));

	const counter = (
		scopeType: string,
		scopeId: string,
		window: string,
		start: string,
		usd: string
	) => ({
		scopeType,
		scopeId,
		window,
		windowStart: new Date(start),
		spentUsd: usd
	});
	await db.insert(spendCounter).values([
		counter('organization', 'organization', 'month', '2026-03-01T00:00:00Z', '40'),
		counter('team', a.teamId, 'day', '2026-03-15T00:00:00Z', '7'),
		counter('project', a.projectId, 'month', '2026-03-01T00:00:00Z', '30'),
		counter('token', a.tokenId, 'day', '2026-03-15T00:00:00Z', '2'),
		// yesterday's window says nothing about today
		counter('token', a.tokenId, 'day', '2026-03-14T00:00:00Z', '4')
	]);
});

describe('budgetStatuses (real SQL)', () => {
	it('reads the current windows of every level from the counters', async () => {
		const statuses = await budgetStatuses(ALL, { now });
		expect(statuses.map((s) => [s.scope, s.daily, s.monthly])).toEqual([
			['organization', null, { budgetUsd: 1000, spentUsd: 40 }],
			['team', { budgetUsd: 50, spentUsd: 7 }, null],
			['project', null, { budgetUsd: 100, spentUsd: 30 }],
			['token', { budgetUsd: 5, spentUsd: 2 }, null]
		]);
		expect(statuses[3]).toMatchObject({ name: 'a-token', context: 'a-project' });
	});

	it('hides the organization and team pools from a single project', async () => {
		const only: Visibility = { all: false, teamIds: [], projectIds: [a.projectId] };
		expect((await budgetStatuses(only, { now })).map((s) => s.scope)).toEqual(['project', 'token']);
		expect(await budgetStatuses({ all: false, teamIds: [], projectIds: [] }, { now })).toEqual([]);
	});

	it('narrows to one pool for a detail page', async () => {
		const statuses = await budgetStatuses(ALL, {
			now,
			only: { scope: 'project', id: a.projectId }
		});
		expect(statuses.map((s) => s.id)).toEqual([a.projectId]);
	});
});
