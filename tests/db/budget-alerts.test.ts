import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ORGANIZATION } from '#lib/permissions.ts';
import { sweepBudgetAlerts } from '#lib/server/budget-alerts.ts';
import { db } from '#lib/server/db/index.ts';
import {
	budgetAlertState,
	project,
	settings,
	spendCounter,
	team,
	token
} from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { person, seedHierarchy, type Hierarchy } from '../setup/console';

const mail = vi.hoisted(() => ({
	configured: true,
	send: vi.fn<
		(data: { to: string[]; subject: string; window: string; level: string }) => Promise<boolean>
	>()
}));
vi.mock('#lib/server/email.ts', () => ({
	organizationName: () => 'uprox',
	smtpConfigured: () => mail.configured,
	sendBudgetAlertEmail: mail.send
}));

const NOW = new Date('2026-03-15T12:00:00Z');
const DAY = new Date('2026-03-15T00:00:00Z');
const MONTH = new Date('2026-03-01T00:00:00Z');

let h: Hierarchy;
let admins: string[];
beforeAll(async () => {
	h = await seedHierarchy();
	const people = [await person(['owner', ORGANIZATION]), await person(['admin', ORGANIZATION])];
	await person(['admin', h.scope.teamA]);
	admins = people.map((p) => p.email);
});
beforeEach(async () => {
	mail.configured = true;
	mail.send.mockReset().mockResolvedValue(true);
	await db.delete(spendCounter);
	await db.delete(budgetAlertState);
	await db.update(settings).set({ budgetAlertsEnabled: true, monthlyBudgetUsd: null });
	await db.update(project).set({ dailyBudgetUsd: null });
});

const spend = (scopeType: string, scopeId: string, window: 'day' | 'month', spentUsd: string) =>
	db
		.insert(spendCounter)
		.values({ scopeType, scopeId, window, windowStart: window === 'day' ? DAY : MONTH, spentUsd })
		.onConflictDoUpdate({
			target: [
				spendCounter.scopeType,
				spendCounter.scopeId,
				spendCounter.window,
				spendCounter.windowStart
			],
			set: { spentUsd }
		});
const sent = () => mail.send.mock.calls.map(([m]) => [m.subject, m.window, m.level]);

it('alerts for all four levels', async () => {
	await db.update(settings).set({ monthlyBudgetUsd: '100' });
	await db.update(team).set({ dailyBudgetUsd: '10' }).where(eq(team.id, h.teamA));
	await db.update(project).set({ dailyBudgetUsd: '10' }).where(eq(project.id, h.a1));
	const [t] = await db
		.insert(token)
		.values({ projectId: h.a1, name: 'Bot', display: 'd', hashedToken: 'x', dailyBudgetUsd: '10' })
		.returning();
	await spend('organization', 'organization', 'month', '80');
	await spend('team', h.teamA, 'day', '10');
	await spend('project', h.a1, 'day', '7.99');
	await spend('token', t!.id, 'day', '12');

	expect(await sweepBudgetAlerts(NOW)).toBe(3);
	expect(sent()).toEqual([
		['The organization', 'monthly', 'warn'],
		['Team A', 'daily', 'over'],
		['Token Bot', 'daily', 'over']
	]);
	expect(new Set(mail.send.mock.calls[0]![0].to)).toEqual(new Set(admins));
	await db.delete(token);
	await db.update(team).set({ dailyBudgetUsd: null });
});

it('mails once per window and level', async () => {
	await db.update(project).set({ dailyBudgetUsd: '10' }).where(eq(project.id, h.a1));
	await spend('project', h.a1, 'day', '8');
	expect(await sweepBudgetAlerts(NOW)).toBe(1);
	expect(await sweepBudgetAlerts(NOW)).toBe(0);
	await spend('project', h.a1, 'day', '10');
	expect(await sweepBudgetAlerts(NOW)).toBe(1);
	expect(await sweepBudgetAlerts(NOW)).toBe(0);
	// yesterday's counter says nothing about a new day
	expect(await sweepBudgetAlerts(new Date('2026-03-16T00:00:01Z'))).toBe(0);
	expect(sent().map(([, , level]) => level)).toEqual(['warn', 'over']);
});

it('tries again after a failed mail', async () => {
	await db.update(project).set({ dailyBudgetUsd: '10' }).where(eq(project.id, h.a1));
	await spend('project', h.a1, 'day', '8');
	mail.send.mockResolvedValueOnce(false);
	expect(await sweepBudgetAlerts(NOW)).toBe(0);
	expect(await sweepBudgetAlerts(NOW)).toBe(1);
	await spend('project', h.a1, 'day', '11');
	mail.send.mockResolvedValueOnce(false);
	expect(await sweepBudgetAlerts(NOW)).toBe(0);
	expect(await db.select().from(budgetAlertState)).toMatchObject([{ lastLevel: 'warn' }]);
	expect(await sweepBudgetAlerts(NOW)).toBe(1);
});

it('claims nothing while alerts or mail are off', async () => {
	await db.update(project).set({ dailyBudgetUsd: '10' }).where(eq(project.id, h.a1));
	await spend('project', h.a1, 'day', '8');
	mail.configured = false;
	expect(await sweepBudgetAlerts(NOW)).toBe(0);
	mail.configured = true;
	await db.update(settings).set({ budgetAlertsEnabled: false });
	expect(await sweepBudgetAlerts(NOW)).toBe(0);
	expect(await db.select().from(budgetAlertState)).toEqual([]);
});
