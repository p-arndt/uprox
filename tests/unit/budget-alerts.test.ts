import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * budget-alerts.ts decides which scope and level an alert belongs to and hands
 * it to the notification emitter. The emitter is stubbed here, so the test asserts
 * the routing and the dedupe key without any db, email or network.
 */

const settings = {
	budgetAlertsEnabled: true,
	budgetAlertThresholdPct: 80,
	budgetAlertEmail: null as string | null
};
vi.mock('#lib/server/settings.ts', () => ({ getSettings: () => Promise.resolve(settings) }));

// Controllable realized spend for both windows.
let spend = {
	dayStart: new Date('2026-01-01T00:00:00Z'),
	monthStart: new Date('2026-01-01T00:00:00Z'),
	dailySpent: 0,
	monthlySpent: 0
};
const currentSpend = vi.fn<(...args: unknown[]) => Promise<typeof spend>>(() =>
	Promise.resolve(spend)
);
vi.mock('#lib/server/budget.ts', () => ({ currentSpend: (...a: unknown[]) => currentSpend(...a) }));

const emitNotification = vi.fn<(draft: Record<string, unknown>) => Promise<string | null>>(() =>
	Promise.resolve('event-id')
);
vi.mock('#lib/server/notifications/emit.ts', () => ({
	emitNotification: (draft: Record<string, unknown>) => emitNotification(draft)
}));

import {
	maybeSendBudgetAlert,
	maybeSendInstanceBudgetAlert,
	maybeSendTokenBudgetAlert
} from '#lib/server/budget-alerts.ts';

beforeEach(() => {
	spend = { ...spend, dailySpent: 0, monthlySpent: 0 };
	settings.budgetAlertEmail = null;
	emitNotification.mockClear();
	currentSpend.mockClear();
});

describe('budget alerts emit notifications per scope and level', () => {
	it('announces an instance overrun as danger, keyed by level and window start', async () => {
		spend.dailySpent = 100; // at the ceiling
		await maybeSendInstanceBudgetAlert({ dailyBudgetUsd: 100, monthlyBudgetUsd: 0 });

		expect(currentSpend).toHaveBeenCalledWith('instance', 'instance');
		expect(emitNotification).toHaveBeenCalledTimes(1);
		expect(emitNotification.mock.calls[0]?.[0]).toMatchObject({
			kind: 'budget.over',
			level: 'danger',
			title: 'Instance is over its daily budget',
			dedupeKey: 'budget.over:instance:instance:daily:2026-01-01T00:00:00.000Z'
		});
	});

	it('announces a project warning with the project as the target', async () => {
		spend.monthlySpent = 90; // 90% of 100
		await maybeSendBudgetAlert(
			'svc-1',
			'support-agent',
			{ dailyBudgetUsd: 0, monthlyBudgetUsd: 100 },
			{
				teamId: 'team-1'
			}
		);

		expect(currentSpend).toHaveBeenCalledWith('project', 'svc-1');
		expect(emitNotification.mock.calls[0]?.[0]).toMatchObject({
			kind: 'budget.warn',
			level: 'warn',
			title: 'support-agent has reached 90% of its monthly budget',
			href: '/app/projects/svc-1',
			projectId: 'svc-1',
			teamId: 'team-1'
		});
	});

	it('routes a token alert to the token and its subject', async () => {
		spend.dailySpent = 100;
		await maybeSendTokenBudgetAlert(
			'tok-1',
			'Token in billing / prod',
			{ dailyBudgetUsd: 100, monthlyBudgetUsd: 0 },
			{
				subjectUserId: 'user-1'
			}
		);
		expect(emitNotification.mock.calls[0]?.[0]).toMatchObject({
			kind: 'budget.over',
			tokenId: 'tok-1',
			subjectUserId: 'user-1',
			href: '/app/tokens/tok-1'
		});
	});

	it('forwards the optional budget alert address as an extra email', async () => {
		settings.budgetAlertEmail = 'finance@example.com';
		spend.dailySpent = 100;
		await maybeSendInstanceBudgetAlert({ dailyBudgetUsd: 100, monthlyBudgetUsd: 0 });
		expect(emitNotification.mock.calls[0]?.[0]).toMatchObject({
			extraEmails: ['finance@example.com']
		});
	});

	it('stays silent below the warn threshold', async () => {
		spend.dailySpent = 50; // 50% of 100
		await maybeSendInstanceBudgetAlert({ dailyBudgetUsd: 100, monthlyBudgetUsd: 0 });
		expect(emitNotification).not.toHaveBeenCalled();
	});
});
