import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import { orgUsageTokenTypesSeries } from '#lib/server/usage-queries/token-types.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';

const range: ResolvedRange = {
	key: 'custom',
	start: new Date('2026-11-01T00:00:00Z'),
	end: new Date('2026-12-01T00:00:00Z')
};
const at = new Date('2026-11-15T12:00:00Z');

describe('orgUsageTokenTypesSeries (real SQL)', () => {
	beforeEach(async () => {
		await db.delete(auditLog);
	});

	it('splits each bucket into fresh input, cache read, cache write and output', async () => {
		await db.insert(auditLog).values([
			// 1000 input of which 300 read from the cache and 100 written to it
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'gpt-4o',
				inputTokens: 1000,
				providerCachedTokens: 300,
				cacheWriteTokens: 100,
				outputTokens: 50,
				createdAt: at
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'gpt-4o',
				inputTokens: 200,
				outputTokens: 10,
				createdAt: at
			},
			// a cache count above the input count is clamped, as the meter card does
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'gpt-4o',
				inputTokens: 100,
				providerCachedTokens: 150,
				createdAt: at
			},
			// embeddings are metered on their own line and never cached
			{
				action: 'gateway.embeddings',
				status: 'ok',
				model: 'text-embedding-3-small',
				inputTokens: 500,
				createdAt: at
			}
		]);

		const result = await orgUsageTokenTypesSeries(range, { visible: null, unit: 'day' });
		const total = (key: string) =>
			result.series.find((s) => s.key === key)?.points.reduce((a, p) => a + p.tokens, 0);

		expect(total('input')).toBe(600 + 200);
		expect(total('cacheRead')).toBe(300 + 150);
		expect(total('cacheWrite')).toBe(100);
		expect(total('output')).toBe(50 + 10);
		expect(result.series.map((s) => s.key)).toEqual(['input', 'cacheRead', 'cacheWrite', 'output']);

		// every bucket of the window is present, and each series lines up with them
		expect(result.buckets.length).toBeGreaterThan(0);
		for (const s of result.series) expect(s.points).toHaveLength(result.buckets.length);
	});
});
