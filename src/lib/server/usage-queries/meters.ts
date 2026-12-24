/** Token meter decomposition of spend. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import type { BucketChoice, ResolvedRange } from '#lib/features/usage/range.ts';
import {
	METER_ORDER,
	splitMeters,
	meterListCosts,
	providerCacheSaving,
	allocateCost,
	addMeterValues,
	emptyMeterValues,
	sumMeterValues,
	type MeterTokenSums
} from '#lib/features/usage/meters.ts';
import { usageWhere, type ScopeOpts } from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import type { GroupedSeries, GroupedSeriesResult } from '#lib/features/usage/types.ts';
import { METER_SUM_SELECT, meterLabel } from '#lib/server/usage-queries/meter-sql.ts';
import { ALL_LINES, bucketedMeterCells } from '#lib/server/usage-queries/meter-cells.ts';
import { loadRateCards, ratesFor } from '#lib/server/usage-queries/rate-cards.ts';
import type { TokenMeter, TokenMeterBreakdown } from '#lib/features/usage/meter-types.ts';

/**
 * Decompose the window's token volume into its billing meters, with the cost
 * each caching layer avoided.
 *
 * Grouped per (model, tier) rather than over the window as a whole: each group
 * is priced at its own rate card, and its list split is reconciled against its
 * own recorded spend, so one mispriced model can't shift the attribution of
 * every other. The meters still partition the window exactly.
 */
export async function orgTokenMeters(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts = {}
): Promise<TokenMeterBreakdown> {
	const rows = await db
		.select({
			model: requestLog.model,
			tier: requestLog.contextTier,
			...METER_SUM_SELECT,
			cost: sql<string>`coalesce(sum(${requestLog.costUsd}), 0)::text`,
			saved: sql<string>`coalesce(sum(${requestLog.savedUsd}), 0)::text`,
			savedInput: sql<number>`coalesce(sum(${requestLog.savedInputTokens}), 0)::bigint`,
			savedOutput: sql<number>`coalesce(sum(${requestLog.savedOutputTokens}), 0)::bigint`
		})
		.from(requestLog)
		.where(usageWhere(visibility, range, opts))
		.groupBy(requestLog.model, requestLog.contextTier);

	const prices = await loadRateCards();

	const tokens = emptyMeterValues();
	const costs = emptyMeterValues();
	let costUsd = 0;
	let savedUsd = 0;
	let savedInputTokens = 0;
	let savedOutputTokens = 0;
	let providerCacheSavedUsd = 0;

	for (const r of rows) {
		const sums: MeterTokenSums = {
			inputTokens: Number(r.inputTokens ?? 0),
			outputTokens: Number(r.outputTokens ?? 0),
			cacheReadTokens: Number(r.cacheReadTokens ?? 0),
			cacheWriteTokens: Number(r.cacheWriteTokens ?? 0),
			embeddingInputTokens: Number(r.embeddingInputTokens ?? 0),
			embeddingOutputTokens: Number(r.embeddingOutputTokens ?? 0)
		};
		const rowCost = Number(r.cost ?? 0);
		const rates = ratesFor(prices, r.model, r.tier);

		addMeterValues(tokens, splitMeters(sums));
		addMeterValues(costs, allocateCost(meterListCosts(sums, rates), splitMeters(sums), rowCost));

		costUsd += rowCost;
		savedUsd += Number(r.saved ?? 0);
		savedInputTokens += Number(r.savedInput ?? 0);
		savedOutputTokens += Number(r.savedOutput ?? 0);
		providerCacheSavedUsd += providerCacheSaving(sums, rates);
	}

	const meters: TokenMeter[] = METER_ORDER.map((key) => ({
		key,
		tokens: tokens[key],
		costUsd: costs[key]
	}));

	return {
		meters,
		totalTokens: sumMeterValues(tokens),
		costUsd,
		savedUsd,
		savedInputTokens,
		savedOutputTokens,
		providerCacheSavedUsd
	};
}

/**
 * The token meters bucketed over time, shaped as a {@link GroupedSeriesResult}
 * so the cost-analysis stacked chart can render it unchanged — same tooltip,
 * axis and 100%-stacked mode, no second charting path to keep in step.
 *
 * Answers the question the single composition bar can't: whether the mix is
 * *moving*. A cache-read share climbing week over week is the thing an operator
 * is trying to engineer for, and a flat total can hide it entirely.
 */
export async function orgTokenMetersSeries(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts & { unit?: BucketChoice } = {}
): Promise<GroupedSeriesResult> {
	const { unit, buckets, cells } = await bucketedMeterCells(visibility, range, opts);

	const series: GroupedSeries[] = METER_ORDER.map((key) => {
		const points = buckets.map((_, b) => {
			const cell = cells[b]?.get(ALL_LINES);
			return {
				requests: 0,
				denied: 0,
				costUsd: cell?.costs[key] ?? 0,
				tokens: cell?.tokens[key] ?? 0
			};
		});
		return {
			key,
			label: meterLabel(key),
			hint: null,
			points,
			costUsd: points.reduce((a, c) => a + c.costUsd, 0),
			requests: 0,
			tokens: points.reduce((a, c) => a + c.tokens, 0)
		};
	}).filter((x) => x.tokens > 0);

	return { unit, buckets, series, hasOthers: false };
}
