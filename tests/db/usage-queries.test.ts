import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { providerConnection, requestLog } from '#lib/server/db/schema.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';
import {
	NULL_VALUE,
	OTHERS_KEY,
	USAGE_DIMENSIONS,
	type UsageDimension,
	valueLabel
} from '#lib/features/usage/group.ts';
import {
	orgUsageByDimension,
	orgUsageFilterOptions,
	orgUsageSeriesGrouped
} from '#lib/server/usage-queries/by-dimension.ts';
import { orgUsageTrend } from '#lib/server/usage-queries/trend.ts';
import { orgUsageTotals } from '#lib/server/usage-queries/totals.ts';
import { orgTokenMeters } from '#lib/server/usage-queries/meters.ts';
import { orgTopMovers } from '#lib/server/usage-queries/movers.ts';
import { orgModelEfficiency } from '#lib/server/usage-queries/efficiency.ts';
import { orgPerformance } from '#lib/server/usage-queries/performance.ts';
import { orgUsageRhythm } from '#lib/server/usage-queries/rhythm.ts';
import { lastRequestAt } from '#lib/server/usage-queries/last-request.ts';
import { orgDailyStats, orgStats } from '#lib/server/usage-queries/overview.ts';
import { createOwner, request, type Owner } from '../fixtures/traffic';

const ALL: Visibility = { all: true };
const NOTHING: Visibility = { all: false, teamIds: [], projectIds: [] };

const range: ResolvedRange = {
	key: 'custom',
	start: new Date('2026-03-01T00:00:00Z'),
	end: new Date('2026-03-03T00:00:00Z')
};

let a: Owner;
let b: Owner;
let connectionId: string;

beforeAll(async () => {
	a = await createOwner('a');
	b = await createOwner('b');
	const [connection] = await db
		.insert(providerConnection)
		.values({ slug: 'eu', provider: 'openai', label: 'Europe', encryptedKey: 'x.y.z' })
		.returning();
	connectionId = connection!.id;

	const at = (iso: string) => new Date(iso);
	await db.insert(requestLog).values([
		request(a, {
			createdAt: at('2026-03-01T23:30:00Z'),
			provider: 'openai',
			connectionId,
			model: 'gpt-x',
			costUsd: '1',
			inputTokens: 1000,
			outputTokens: 100,
			cacheReadTokens: 400,
			latencyMs: 200
		}),
		// a cache hit: its near-zero latency must not count as a provider round trip
		request(a, {
			createdAt: at('2026-03-02T00:30:00Z'),
			model: 'gpt-x',
			costUsd: '0',
			savedUsd: '1',
			savedInputTokens: 1000,
			latencyMs: 1
		}),
		request(b, {
			createdAt: at('2026-03-02T10:00:00Z'),
			environment: 'staging',
			provider: 'anthropic',
			model: 'claude-x',
			costUsd: '4',
			inputTokens: 10,
			outputTokens: 10,
			latencyMs: 400
		}),
		// outside the window: the end is exclusive
		request(b, { createdAt: at('2026-03-03T00:00:00Z'), costUsd: '100', model: 'claude-x' })
	]);
});

const onlyA = (): Visibility => ({ all: false, teamIds: [], projectIds: [a.projectId] });

describe('visibility', () => {
	it('limits totals to what is visible, a team including its projects', async () => {
		expect((await orgUsageTotals(ALL, range)).costUsd).toBe(5);
		expect((await orgUsageTotals(onlyA(), range)).costUsd).toBe(1);
		const teamB: Visibility = { all: false, teamIds: [b.teamId], projectIds: [] };
		expect((await orgUsageTotals(teamB, range)).costUsd).toBe(4);
		const both: Visibility = { all: false, teamIds: [b.teamId], projectIds: [a.projectId] };
		expect((await orgUsageTotals(both, range)).costUsd).toBe(5);
	});

	it('shows nothing at all for an empty visibility', async () => {
		expect((await orgUsageTotals(NOTHING, range)).requests).toBe(0);
		expect(await orgUsageByDimension(NOTHING, range, 'project')).toEqual([]);
		expect((await orgTokenMeters(NOTHING, range)).totalTokens).toBe(0);
		expect(await orgModelEfficiency(NOTHING, range)).toEqual([]);
		expect(await lastRequestAt(NOTHING)).toBeNull();
		expect((await orgUsageSeriesGrouped(NOTHING, range, 'project')).series).toEqual([]);
		expect(await orgStats(NOTHING)).toMatchObject({ projects: 0, connections: 0, requests: 0 });
		expect((await orgDailyStats(NOTHING, 3)).every((d) => d.requests === 0)).toBe(true);
	});

	it('cannot be widened by a filter or scope naming a hidden project', async () => {
		const filtered = await orgUsageTotals(onlyA(), range, {
			filters: [{ dim: 'project', values: [b.projectId] }]
		});
		expect(filtered.requests).toBe(0);
		expect((await orgUsageTotals(onlyA(), range, { projectId: b.projectId })).requests).toBe(0);
	});
});

describe('dimensions', () => {
	it('answers every dimension in ranking, series and filter options', async () => {
		for (const { key } of USAGE_DIMENSIONS) {
			const rows = await orgUsageByDimension(ALL, range, key);
			expect(rows.length, key).toBeGreaterThan(0);
			const grouped = await orgUsageSeriesGrouped(ALL, range, key, { unit: 'day' });
			expect(grouped.series.length, key).toBeGreaterThan(0);
		}
		const options = await orgUsageFilterOptions(
			ALL,
			range,
			USAGE_DIMENSIONS.map((d) => d.key)
		);
		expect(options.environment.map((o) => o.value).sort()).toEqual(['production', 'staging']);
	});

	it('adds up over time to the totals and leaves an empty bucket without a response time', async () => {
		const longer = { ...range, start: new Date('2026-02-28T00:00:00Z') };
		const points = await orgUsageTrend(ALL, longer, { unit: 'day' });
		const totals = await orgUsageTotals(ALL, longer);
		expect(points.map((p) => p.bucket.slice(0, 10))).toEqual([
			'2026-02-28',
			'2026-03-01',
			'2026-03-02'
		]);
		expect(points[0]).toMatchObject({ requests: 0, costUsd: 0, latencyP50: null });
		const sum = (of: (p: (typeof points)[number]) => number) =>
			points.reduce((all, p) => all + of(p), 0);
		expect(sum((p) => p.requests)).toBe(totals.requests);
		expect(sum((p) => p.costUsd)).toBe(totals.costUsd);
		expect(sum((p) => p.cacheReadTokens)).toBe(totals.cacheReadTokens);
		// the cache hit of that day has no say in its response time
		expect(points[2]?.latencyP50).toBe(400);
		expect((await orgUsageTrend(NOTHING, range)).every((p) => p.requests === 0)).toBe(true);
	});

	it('folds the rest into "Others", but keeps the name of a single one', async () => {
		const keys = async (dim: UsageDimension, limit: number) =>
			(await orgUsageSeriesGrouped(ALL, range, dim, { limit })).series.map((s) => s.key);
		expect(await keys('project', 1)).toEqual([b.projectId, a.projectId]);
		const lines = (await orgUsageByDimension(ALL, range, 'line')).map((r) => r.key);
		expect(lines.length).toBeGreaterThan(2);
		expect(await keys('line', lines.length - 1)).toEqual(lines);
		expect(await keys('line', 1)).toEqual([lines[0], OTHERS_KEY]);
	});

	it('names entities from their tables and keeps unrouted traffic', async () => {
		const projects = await orgUsageByDimension(ALL, range, 'project');
		expect(projects.map((r) => r.label)).toEqual(['b-project', 'a-project']);
		const connections = await orgUsageByDimension(ALL, range, 'connection');
		expect(connections.map((r) => [r.key, valueLabel('connection', r.key, r.label)])).toEqual([
			[NULL_VALUE, 'Unrouted'],
			[connectionId, 'Europe']
		]);
	});

	it('buckets by UTC day and filters by the new dimensions', async () => {
		const { buckets, series } = await orgUsageSeriesGrouped(ALL, range, 'environment', {
			unit: 'day',
			filters: [{ dim: 'environment', values: ['production'] }]
		});
		expect(buckets.slice(0, 2)).toEqual(['2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z']);
		expect(series.map((s) => s.key)).toEqual(['production']);
		expect(series[0]?.points.slice(0, 2).map((p) => [p.requests, p.costUsd])).toEqual([
			[1, 1],
			[1, 0]
		]);
	});

	it('leaves cache hits out of the latency percentiles', async () => {
		const totals = await orgUsageTotals(ALL, range, { tokenId: a.tokenId });
		expect(totals).toMatchObject({ latencyP50: 200, cacheReadTokens: 400 });
		const [model] = await orgModelEfficiency(ALL, range, { tokenId: a.tokenId });
		expect(model?.latencyP50).toBe(200);
	});

	it('sorts traffic into weekdays and hours of the given time zone', async () => {
		const { cells, peakMinute } = await orgUsageRhythm(ALL, range, 'Europe/Berlin');
		// Sunday 23:30 UTC is already Monday in Berlin
		expect(cells.map((c) => [c.weekday, c.hour, c.requests, c.costUsd])).toEqual([
			[0, 0, 1, 1],
			[0, 1, 1, 0],
			[0, 11, 1, 4]
		]);
		expect(peakMinute?.requests).toBe(1);
		expect((await orgUsageRhythm(NOTHING, range, 'UTC')).cells).toEqual([]);
	});

	it('compares with a previous window under the same visibility', async () => {
		const previous: ResolvedRange = {
			key: 'custom',
			start: new Date('2026-02-27T00:00:00Z'),
			end: range.start
		};
		const movers = await orgTopMovers(onlyA(), range, previous, 'project');
		expect(movers.map((m) => [m.label, m.deltaUsd])).toEqual([['a-project', 1]]);
	});

	it('reports all-time figures for the overview', async () => {
		expect(await orgStats(ALL)).toMatchObject({
			projects: 2,
			connections: 1,
			activeTokens: 2,
			requests: 4,
			cacheHits: 1
		});
		expect(await lastRequestAt(onlyA())).toBe('2026-03-02T00:30:00.000Z');
	});
	it('measures speed on streamed answers and counts problems and cache hits', async () => {
		const c = await createOwner('c');
		const day: ResolvedRange = {
			key: 'custom',
			start: new Date('2026-04-01T00:00:00Z'),
			end: new Date('2026-04-02T00:00:00Z')
		};
		const createdAt = new Date('2026-04-01T08:00:00Z');
		await db.insert(requestLog).values([
			request(c, {
				createdAt,
				streamed: true,
				firstByteMs: 500,
				latencyMs: 2500,
				outputTokens: 100
			}),
			request(c, { createdAt, firstByteMs: 900, latencyMs: 900, outputTokens: 100 }),
			request(c, { createdAt, savedUsd: '2', savedInputTokens: 5, latencyMs: 1 }),
			request(c, { createdAt, status: 'deny', statusCode: 402, latencyMs: 1 })
		]);
		const result = await orgPerformance(ALL, day, { tokenId: c.tokenId, unit: 'hour' });
		expect(result).toMatchObject({
			latencyP50: 1700,
			firstByteP50: 500,
			tokensPerSecond: 50,
			cacheHits: 1,
			savedUsd: 2,
			problems: [{ status: 'deny', statusCode: 402, requests: 1 }]
		});
		expect(result.points[7]?.latencyP50).toBeNull();
		expect(result.points[8]?.latencyP50).toBe(1700);
		const hidden = await orgPerformance(NOTHING, day);
		expect(hidden).toMatchObject({ latencyP50: null, cacheHits: 0, problems: [] });
	});
});
