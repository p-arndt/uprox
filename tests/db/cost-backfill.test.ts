import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog, spendCounter } from '#lib/server/db/schema.ts';
import { createOrgModelPrice, invalidatePriceCache } from '#lib/server/pricing.ts';
import { backfillMissingCosts, unpricedSummary } from '#lib/server/cost-backfill.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import { createActor, createOwner, request, type Owner } from '../fixtures/traffic';

const ALL: Visibility = { all: true };

let owner: Owner;

const logged = (model: string | null, extra: Partial<typeof requestLog.$inferInsert> = {}) =>
	request(owner, { model, inputTokens: 1_000_000, outputTokens: 100_000, ...extra });

const price = async (input: Parameters<typeof createOrgModelPrice>[0]) =>
	createOrgModelPrice(input, await createActor(['prices.write']));

const costs = async () =>
	(
		(await db.execute(
			sql`select model, cost_usd, context_tier from request_log order by model, cost_usd`
		)) as unknown as {
			model: string | null;
			cost_usd: string | null;
			context_tier: string | null;
		}[]
	).map((r) => [r.model, r.cost_usd == null ? null : Number(r.cost_usd), r.context_tier]);

const counters = async () =>
	(await db.select().from(spendCounter))
		.map((c) => [c.scopeType, c.window, c.windowStart.toISOString(), Number(c.spentUsd)])
		.sort((a, b) => String(a).localeCompare(String(b)));

describe('cost backfill (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from request_log`);
		await db.execute(sql`delete from spend_counter`);
		await db.execute(sql`delete from model_price`);
		invalidatePriceCache();
		owner = await createOwner('a');
	});

	it('summarises the backlog per model and whether a price now resolves', async () => {
		await db
			.insert(requestLog)
			.values([logged('acme-1'), logged('acme-1'), logged('nobody-knows')]);
		await price({ model: 'acme', inputPerMtok: 1, outputPerMtok: 10 });

		expect(await unpricedSummary(ALL)).toEqual({
			priceable: 2,
			missing: 1,
			models: [
				{ model: 'acme-1', requests: 2, priceable: true },
				{ model: 'nobody-knows', requests: 1, priceable: false }
			]
		});
		expect((await unpricedSummary({ all: false, teamIds: [], projectIds: [] })).models).toEqual([]);
	});

	it('costs only unpriced rows with usage, like the gateway would, and is idempotent', async () => {
		await db.insert(requestLog).values([
			// 1M in @ $1 (200k of it cache reads @ 0.1×) + 100k out @ $10
			logged('acme-1', { cacheReadTokens: 200_000 }),
			// already billed at the time: never rewritten
			logged('acme-1', { costUsd: '9', contextTier: 'standard' }),
			// no usage (a denial): nothing to price
			logged('acme-1', { inputTokens: null, outputTokens: null, status: 'deny' }),
			logged('nobody-knows')
		]);
		await price({ model: 'acme', inputPerMtok: 1, outputPerMtok: 10 });

		expect(await backfillMissingCosts(ALL)).toBe(1);
		expect(await costs()).toEqual([
			['acme-1', 1.82, 'standard'],
			['acme-1', 9, 'standard'],
			['acme-1', null, null],
			['nobody-knows', null, null]
		]);
		expect(await backfillMissingCosts(ALL)).toBe(0);
		expect((await unpricedSummary(ALL)).priceable).toBe(0);
	});

	it('charges every pool in the UTC windows of the request, adding to recorded spend', async () => {
		await db.insert(spendCounter).values({
			scopeType: 'organization',
			scopeId: 'organization',
			window: 'month',
			windowStart: new Date('2026-03-01T00:00:00Z'),
			spentUsd: '5'
		});
		await db
			.insert(requestLog)
			.values([
				logged('acme-1', { outputTokens: 0, createdAt: new Date('2026-03-31T23:59:00Z') }),
				logged('acme-1', { outputTokens: 0, createdAt: new Date('2026-03-31T01:00:00Z') })
			]);
		await price({ model: 'acme', inputPerMtok: 1, outputPerMtok: 1 });

		await backfillMissingCosts(ALL);
		await backfillMissingCosts(ALL);

		const day = '2026-03-31T00:00:00.000Z';
		const month = '2026-03-01T00:00:00.000Z';
		expect(await counters()).toEqual([
			['organization', 'day', day, 2],
			['organization', 'month', month, 7],
			['project', 'day', day, 2],
			['project', 'month', month, 2],
			['team', 'day', day, 2],
			['team', 'month', month, 2],
			['token', 'day', day, 2],
			['token', 'month', month, 2]
		]);
	});

	it('applies the long-context card and its per-model threshold', async () => {
		await db.insert(requestLog).values(logged('acme-long', { outputTokens: 0 }));
		await price({
			model: 'acme-long',
			inputPerMtok: 1,
			outputPerMtok: 1,
			longInputPerMtok: 2,
			longMinPromptTokens: 500_000
		});
		await backfillMissingCosts(ALL);
		expect(await costs()).toEqual([['acme-long', 2, 'long']]);
	});

	it('works through more rows than one batch', async () => {
		await db
			.insert(requestLog)
			.values(Array.from({ length: 1_205 }, () => logged('acme-1', { outputTokens: 0 })));
		await price({ model: 'acme', inputPerMtok: 1, outputPerMtok: 1 });
		expect(await backfillMissingCosts(ALL)).toBe(1_205);
		expect((await unpricedSummary(ALL)).priceable).toBe(0);
	});
});
