import { describe, it, expect } from 'vitest';
import {
	budgetAlertTitle,
	budgetLevel,
	budgetWarnings,
	BUDGET_WARN_THRESHOLD,
	type BudgetStatus
} from '#lib/features/budget/budget.ts';

const svc = (over: Partial<BudgetStatus> = {}): BudgetStatus => ({
	projectId: 's1',
	projectName: 'api',
	limitLabel: 'standard',
	daily: null,
	monthly: null,
	...over
});

describe('budgetLevel', () => {
	it('classifies below threshold as ok', () => {
		expect(budgetLevel(0)).toBe('ok');
		expect(budgetLevel(0.79)).toBe('ok');
	});

	it('classifies threshold..1 as warn', () => {
		expect(budgetLevel(BUDGET_WARN_THRESHOLD)).toBe('warn');
		expect(budgetLevel(0.95)).toBe('warn');
	});

	it('classifies at/over the ceiling as over', () => {
		expect(budgetLevel(1)).toBe('over');
		expect(budgetLevel(1.4)).toBe('over');
	});
});

describe('budgetWarnings', () => {
	it('ignores projects comfortably under budget', () => {
		const out = budgetWarnings([
			svc({ daily: { budgetUsd: 100, spentUsd: 10 } }),
			svc({ monthly: { budgetUsd: 100, spentUsd: 50 } })
		]);
		expect(out).toEqual([]);
	});

	it('flags a project crossing the warn threshold', () => {
		const out = budgetWarnings([svc({ daily: { budgetUsd: 100, spentUsd: 85 } })]);
		expect(out).toHaveLength(1);
		expect(out[0]).toMatchObject({ level: 'warn', window: 'daily', spentUsd: 85, budgetUsd: 100 });
	});

	it('flags a project over its ceiling as over', () => {
		const out = budgetWarnings([svc({ monthly: { budgetUsd: 20, spentUsd: 25 } })]);
		expect(out[0]).toMatchObject({ level: 'over', window: 'monthly' });
		expect(out[0]?.fraction).toBeCloseTo(1.25);
	});

	it('reports the most-utilized of the two windows for a project', () => {
		// daily is at 90%, monthly at 50% — daily should drive the warning
		const out = budgetWarnings([
			svc({
				daily: { budgetUsd: 10, spentUsd: 9 },
				monthly: { budgetUsd: 100, spentUsd: 50 }
			})
		]);
		expect(out).toHaveLength(1);
		expect(out[0]?.window).toBe('daily');
	});

	it('sorts the loudest (highest utilization) warning first', () => {
		const out = budgetWarnings([
			svc({ projectId: 'a', daily: { budgetUsd: 100, spentUsd: 85 } }),
			svc({ projectId: 'b', daily: { budgetUsd: 100, spentUsd: 130 } })
		]);
		expect(out.map((w) => w.projectId)).toEqual(['b', 'a']);
	});

	it('respects a custom threshold', () => {
		const statuses = [svc({ daily: { budgetUsd: 100, spentUsd: 60 } })];
		expect(budgetWarnings(statuses)).toEqual([]);
		expect(budgetWarnings(statuses, 0.5)).toHaveLength(1);
	});
});

describe('budgetAlertTitle', () => {
	const over = { daily: { budgetUsd: 10, spentUsd: 12 } };
	const near = { daily: { budgetUsd: 10, spentUsd: 9 } };
	const instance = { projectId: 'instance', projectName: 'Instance ceiling', instance: true };
	const title = (statuses: BudgetStatus[]) => budgetAlertTitle(budgetWarnings(statuses));

	it('is empty without warnings', () => {
		expect(title([])).toBe('');
	});

	it('names the one project approaching its ceiling', () => {
		expect(title([svc(near)])).toBe('Project api approaching budget');
	});

	it('counts several projects over budget', () => {
		expect(title([svc(over), svc({ ...over, projectId: 's2', projectName: 'batch' })])).toBe(
			'2 projects over budget'
		);
	});

	it('ranks an exceeded instance ceiling above any project', () => {
		expect(title([svc(over), svc({ ...over, ...instance })])).toBe('Instance budget exceeded');
	});

	it('leads with the projects that are over, not the ones only approaching', () => {
		expect(
			title([
				svc({ ...near, ...instance }),
				svc({ ...over, projectId: 's2', projectName: 'batch' })
			])
		).toBe('Project batch over budget');
	});

	it('flags an instance ceiling that is only approaching', () => {
		expect(title([svc({ ...near, ...instance })])).toBe('Instance approaching budget');
	});
});
