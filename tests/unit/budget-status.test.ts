import { describe, it, expect, vi, beforeEach, assert } from 'vitest';

// orgBudgetStatus reads one row per budgeted project with the project's inline
// ceilings. We stub the drizzle builder chain so the rows are fully controlled
// and assert that the displayed ceiling is the inline value, per window.
let rows: Array<Record<string, unknown>> = [];

vi.mock('#lib/server/db/index.ts', () => {
	const builder = {
		from: () => builder,
		leftJoin: () => builder,
		innerJoin: () => builder,
		where: () => builder,
		groupBy: () => Promise.resolve(rows)
	};
	return { db: { select: () => builder } };
});

import { orgBudgetStatus } from '#lib/server/budget-status.ts';

const row = (over: Record<string, unknown> = {}) => ({
	projectId: 'svc-1',
	projectName: 'api',
	dailyBudget: null,
	monthlyBudget: null,
	dailySpent: '2.5',
	monthlySpent: '40',
	...over
});

beforeEach(() => {
	rows = [];
});

describe('orgBudgetStatus', () => {
	it('reports the project budgets per window', async () => {
		rows = [row({ dailyBudget: '10.0000', monthlyBudget: '100.0000' })];

		const [status] = await orgBudgetStatus(null);
		assert(status);

		expect(status.daily).toEqual({ budgetUsd: 10, spentUsd: 2.5 });
		expect(status.monthly).toEqual({ budgetUsd: 100, spentUsd: 40 });
		expect(status.limitLabel).toBe('project limit');
	});

	it('treats an explicit 0 window as unlimited', async () => {
		rows = [row({ dailyBudget: '0.0000', monthlyBudget: '20.0000' })];

		const [status] = await orgBudgetStatus(null);
		assert(status);

		expect(status.daily).toBeNull();
		expect(status.monthly).toEqual({ budgetUsd: 20, spentUsd: 40 });
	});
});
