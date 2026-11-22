import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken } from '#lib/server/db/schema.ts';
import { createProject } from '#lib/server/projects.ts';
import { invalidateSettingsCache, updateSettings } from '#lib/server/settings.ts';
import { loadOverview } from '#lib/server/overview.ts';
import { defaultEnvironment, defaultTeamId } from './fixtures.ts';

// A fixed "now" so the seeded rows land in known month and fortnight windows.
const NOW = new Date('2026-11-14T12:00:00Z');
const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);

async function resetTables() {
	await db.execute(sql`delete from audit_log`);
	await db.execute(sql`delete from machine_token`);
	await db.execute(sql`delete from project`);
	invalidateSettingsCache();
}

describe('loadOverview (real SQL)', () => {
	beforeEach(resetTables);

	it('reports no traffic and empty tiles on a fresh instance', async () => {
		const overview = await loadOverview(null, NOW);

		expect(overview.hasTraffic).toBe(false);
		expect(overview.spend).toMatchObject({
			monthToDateUsd: 0,
			previousPeriodUsd: 0,
			forecastUsd: 0,
			budgetUsd: null,
			monthStart: '2026-11-01',
			monthEnd: '2026-12-01'
		});
		expect(overview.spend.series).toHaveLength(14);
		expect(overview.spend.series.every((p) => p.cumulativeUsd === 0)).toBe(true);
		expect(overview.health).toMatchObject({ requests: 0, successRate: null, p95LatencyMs: null });
		expect(overview.insights).toEqual([]);
		expect(overview.attention).toEqual([]);
		expect(overview.topProjects).toEqual([]);
		expect(overview.modelMix).toEqual([]);
		expect(overview.recent).toEqual([]);
	});

	it('builds every tile from seeded gateway traffic', async () => {
		await updateSettings({ monthlyBudgetUsd: 200, budgetAlertThresholdPct: 80 });
		const research = (await createProject({ teamId: await defaultTeamId(), name: 'long-context-research' }))!;
		const indexer = (await createProject({ teamId: await defaultTeamId(), name: 'docs-indexer' }))!;
		const [expiring] = await db
			.insert(machineToken)
			.values({
				projectId: research.id,
				environmentId: defaultEnvironment(research.id),
				name: 'ci-bot',
				display: 'uprox_live_a…',
				hashedToken: 'hash-expiring',
				expiresAt: new Date(NOW.getTime() + 2 * DAY)
			})
			.returning();
		await db.insert(machineToken).values([
			{
				projectId: research.id,
				environmentId: defaultEnvironment(research.id),
				name: 'long-lived',
				display: 'uprox_live_b…',
				hashedToken: 'hash-far',
				expiresAt: new Date(NOW.getTime() + 30 * DAY)
			},
			{
				projectId: research.id,
				environmentId: defaultEnvironment(research.id),
				name: 'revoked',
				display: 'uprox_live_c…',
				hashedToken: 'hash-revoked',
				expiresAt: new Date(NOW.getTime() + 2 * DAY),
				revokedAt: NOW
			}
		]);

		await db.insert(auditLog).values([
			{
				action: 'gateway.chat',
				status: 'ok',
				projectId: research.id,
				environmentId: defaultEnvironment(research.id),
				tokenId: expiring!.id,
				provider: 'openai',
				model: 'gpt-5.5-pro',
				costUsd: '4',
				inputTokens: 1000,
				outputTokens: 200,
				latencyMs: 800,
				createdAt: at('2026-11-03T10:00:00Z')
			},
			{
				action: 'gateway.chat',
				status: 'error',
				projectId: research.id,
				environmentId: defaultEnvironment(research.id),
				provider: 'openai',
				model: 'gpt-5.5-pro',
				costUsd: '4',
				latencyMs: 1200,
				createdAt: at('2026-11-10T10:00:00Z')
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				projectId: indexer.id,
				environmentId: defaultEnvironment(indexer.id),
				provider: 'openai',
				model: 'gpt-5.6-terra',
				costUsd: '1',
				latencyMs: 300,
				createdAt: at('2026-11-05T10:00:00Z')
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				projectId: indexer.id,
				environmentId: defaultEnvironment(indexer.id),
				provider: 'openai',
				model: 'gpt-5.6-terra',
				costUsd: '0',
				savedUsd: '2.5',
				detail: 'cache hit',
				createdAt: at('2026-11-06T10:00:00Z')
			},
			{
				action: 'gateway.chat',
				status: 'deny',
				projectId: indexer.id,
				environmentId: defaultEnvironment(indexer.id),
				createdAt: at('2026-11-07T10:00:00Z')
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				projectId: research.id,
				environmentId: defaultEnvironment(research.id),
				provider: 'openai',
				model: 'gpt-5.5-pro',
				costUsd: '20',
				createdAt: at('2026-10-10T10:00:00Z')
			},
			{ action: 'token.create', status: 'ok', createdAt: at('2026-11-08T10:00:00Z') }
		]);

		const overview = await loadOverview(null, NOW);

		expect(overview.hasTraffic).toBe(true);
		expect(overview.spend.monthToDateUsd).toBe(9);
		expect(overview.spend.previousPeriodUsd).toBe(20);
		expect(overview.spend.budgetUsd).toBe(200);
		expect(overview.spend.forecastUsd).toBeCloseTo((9 / 14) * 30);
		expect(overview.spend.series.at(-1)?.cumulativeUsd).toBe(9);
		expect(overview.spend.series.find((p) => p.day === '2026-11-05')?.cumulativeUsd).toBe(5);

		// gateway rows only: the admin action is not traffic
		expect(overview.health.requests).toBe(5);
		expect(overview.health.successRate).toBeCloseTo(0.75);
		// latencies 300, 800, 1200 -> p95 interpolates to 1160
		expect(overview.health.p95LatencyMs).toBe(1160);
		expect(overview.health.dailyRequests.reduce((a, b) => a + b, 0)).toBe(5);

		expect(overview.topProjects.map((p) => [p.name, p.spendUsd])).toEqual([
			['long-context-research', 8],
			['docs-indexer', 1]
		]);
		expect(overview.topProjects[0]!.share).toBeCloseTo(8 / 9);

		expect(overview.insights.map((i) => i.kind)).toEqual([
			'cache-savings',
			'top-spender',
			'model-cost-ratio'
		]);
		expect(overview.insights[0]!.text).toBe('Caching saved you $2.50 this month');
		expect(overview.insights[2]!.text).toBe(
			'gpt-5.5-pro costs 8× more per request than gpt-5.6-terra'
		);

		expect(overview.modelMix.map((m) => m.model)).toEqual(['gpt-5.5-pro', 'gpt-5.6-terra']);

		expect(overview.attention).toEqual([
			{
				level: 'danger',
				text: 'ci-bot expires in 2 days',
				href: `/app/tokens/${expiring!.id}`,
				action: 'Renew token'
			}
		]);

		expect(overview.recent.map((r) => r.status)).toEqual(['error', 'denied', 'ok', 'ok', 'ok']);
		expect(overview.recent[0]).toMatchObject({
			at: '2026-11-10T10:00:00.000Z',
			project: 'long-context-research',
			model: 'gpt-5.5-pro',
			costUsd: 4,
			latencyMs: 1200
		});
	});
});
