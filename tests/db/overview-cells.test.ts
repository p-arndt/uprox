import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import {
	before,
	only,
	overviewRange,
	perBucket,
	total
} from '#lib/features/overview/usage-cells.ts';
import { OTHERS_KEY } from '#lib/features/usage/group.ts';
import { overviewUsage } from '#lib/server/usage-queries/overview-cells.ts';
import { createOwner, request, type Owner } from '../fixtures/traffic';

const NOW = new Date('2026-06-30T12:00:00Z');
const MONTH = overviewRange('30d');
let a: Owner;
let b: Owner;

beforeAll(async () => {
	a = await createOwner('a');
	b = await createOwner('b');
	const at = (iso: string) => new Date(iso);
	await db.insert(requestLog).values([
		request(a, { createdAt: at('2026-06-30T11:00:00Z'), model: 'claude-x', costUsd: '4' }),
		request(a, { createdAt: at('2026-06-01T00:00:00Z'), model: 'gpt-x', costUsd: '2' }),
		request(b, { createdAt: at('2026-06-30T10:00:00Z'), status: 'deny', statusCode: 402 }),
		// the period before, up to the same time of day
		request(a, { createdAt: at('2026-05-31T11:00:00Z'), model: 'claude-x', costUsd: '3' }),
		// later on that day: not part of either period
		request(a, { createdAt: at('2026-05-31T13:00:00Z'), model: 'claude-x', costUsd: '100' })
	]);
});

describe('traffic of the overview', () => {
	it('puts requests into buckets and compares periods of equal length', async () => {
		const usage = await overviewUsage({ all: true }, MONTH, 'project', NOW);
		const spend = perBucket(usage.cells, 'Spend', MONTH.points);
		expect(usage.start).toBe('2026-06-01T00:00:00.000Z');
		expect([spend[0], spend[29], total(spend)]).toEqual([2, 4, 6]);
		expect(before(usage.cells, 'Spend')).toBe(3);
		expect(total(perBucket(usage.cells, 'Failed', MONTH.points))).toBe(1);
		const claude = only(usage.cells, { by: 'model', key: 'claude-x' });
		expect(total(perBucket(claude, 'Spend', MONTH.points))).toBe(4);
		expect(usage.seconds.map((s) => s.label).sort()).toEqual(['a-project', 'b-project']);
	});

	it('shows only what the reader may see', async () => {
		const visibility = { all: false as const, teamIds: [], projectIds: [b.projectId] };
		const usage = await overviewUsage(visibility, MONTH, 'token', NOW);
		expect(usage.seconds.map((s) => s.label)).toEqual(['b-token']);
		expect(total(perBucket(usage.cells, 'Spend', MONTH.points))).toBe(0);
	});

	it('adds up small models as others without losing spend', async () => {
		const now = new Date('2026-09-30T12:00:00Z');
		await db
			.insert(requestLog)
			.values(
				Array.from({ length: 11 }, (_, i) =>
					request(a, { createdAt: new Date('2026-09-20T00:00:00Z'), model: `m${i}`, costUsd: '1' })
				)
			);
		const usage = await overviewUsage({ all: true }, MONTH, 'project', now);
		expect(usage.models).toHaveLength(9);
		const others = only(usage.cells, { by: 'model', key: OTHERS_KEY });
		expect(total(perBucket(others, 'Spend', MONTH.points))).toBe(3);
		expect(total(perBucket(usage.cells, 'Spend', MONTH.points))).toBe(11);
	});
});
