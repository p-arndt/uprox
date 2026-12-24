/** Exact headline usage totals. */
import { sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { requestLog } from '$lib/server/db/schema';
import type { ResolvedRange } from '$lib/features/usage/range';
import { usageWhere, type ScopeOpts } from '$lib/server/usage-queries/predicates';
import { latencyHistogram } from '$lib/server/usage-queries/latency';
import { mapTotalsRow } from '$lib/server/usage-queries/row-mapping';
import type { UsageTotals } from '$lib/features/usage/types';
import type { Visibility } from '$lib/server/visibility';

/**
 * Headline aggregates over the window: the single source for the token and cost
 * cards. Computed in one query rather than summing a breakdown so the figures are
 * exact even past the top-N row limits. The embedding subset is broken out so the
 * page can offer a toggle to exclude high-volume, low-cost embedding tokens.
 */
export async function orgUsageTotals(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts & {
		/**
		 * Set false to skip the latency percentiles (returned as null) when the
		 * caller doesn't show them, e.g. the previous-period comparison.
		 */
		latency?: boolean;
	} = {}
): Promise<UsageTotals> {
	const embedding = sql`${requestLog.model} ilike '%embedding%'`;
	const [[row], histogram] = await Promise.all([
		db
			.select({
				requests: sql<number>`count(*)::int`,
				cost: sql<string>`coalesce(sum(${requestLog.costUsd}), 0)::text`,
				errors: sql<number>`(count(*) filter (where ${requestLog.status} = 'error'))::int`,
				denied: sql<number>`(count(*) filter (where ${requestLog.status} = 'deny'))::int`,
				inputTokens: sql<number>`coalesce(sum(${requestLog.inputTokens}), 0)::bigint`,
				outputTokens: sql<number>`coalesce(sum(${requestLog.outputTokens}), 0)::bigint`,
				savedInputTokens: sql<number>`coalesce(sum(${requestLog.savedInputTokens}), 0)::bigint`,
				cacheReadTokens: sql<number>`coalesce(sum(${requestLog.cacheReadTokens}), 0)::bigint`,
				embeddingInputTokens: sql<number>`coalesce(sum(${requestLog.inputTokens}) filter (where ${embedding}), 0)::bigint`,
				embeddingOutputTokens: sql<number>`coalesce(sum(${requestLog.outputTokens}) filter (where ${embedding}), 0)::bigint`
			})
			.from(requestLog)
			.where(usageWhere(visibility, range, opts)),
		opts.latency === false ? Promise.resolve([]) : latencyHistogram(visibility, range, opts)
	]);

	return mapTotalsRow(row, histogram);
}
