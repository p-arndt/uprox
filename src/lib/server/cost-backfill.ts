/**
 * Backfill the cost of gateway requests that were recorded without one because
 * their model had no price at the time. Once a price exists (added by hand or by
 * the LiteLLM sync), the stored token counts are enough to cost them exactly as
 * the gateway would have: same resolver, same tier rule, same cache fallbacks.
 *
 * Only rows with a NULL cost and recorded input tokens are touched, so a run is
 * idempotent and never rewrites a cost that was billed at the time. Backfilled
 * spend counts toward budgets like any other: the same transaction adds it to
 * the spend counters of the windows the requests fell into.
 */
import { and, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog, spendCounter } from '#lib/server/db/schema.ts';
import { getEffectivePriceMap } from '#lib/server/pricing.ts';
import { contextTierForPromptTokens, costFromPrice, resolvePrice } from '#lib/server/providers.ts';
import { visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

const BATCH_SIZE = 1000;

/** Visible rows that reported usage but carry no cost: what the partial index covers. */
const unpriced = (visibility: Visibility) =>
	and(
		visibilityPredicate(visibility, requestLog),
		isNull(requestLog.costUsd),
		isNotNull(requestLog.inputTokens)
	);

export interface UnpricedModel {
	model: string;
	requests: number;
	/** true when a price now resolves for this model, i.e. it can be backfilled */
	priceable: boolean;
}

export interface UnpricedSummary {
	/** requests that can be priced now */
	priceable: number;
	/** requests whose model still has no price */
	missing: number;
	/** per model, most requests first */
	models: UnpricedModel[];
}

/** The unpriced backlog per model, and which of it the current prices can cover. */
export async function unpricedSummary(visibility: Visibility): Promise<UnpricedSummary> {
	const rows = await db
		.select({ model: requestLog.model, requests: sql<number>`count(*)::int` })
		.from(requestLog)
		.where(and(unpriced(visibility), isNotNull(requestLog.model)))
		.groupBy(requestLog.model);
	const prices = await getEffectivePriceMap();
	const models = rows
		.map((r) => ({
			model: r.model!,
			requests: Number(r.requests),
			priceable: resolvePrice(prices, r.model!) != null
		}))
		.sort((a, b) => b.requests - a.requests || a.model.localeCompare(b.model));
	let priceable = 0;
	let missing = 0;
	for (const m of models) {
		if (m.priceable) priceable += m.requests;
		else missing += m.requests;
	}
	return { priceable, missing, models };
}

/**
 * Writes the costs and charges them to every budget pool of the priced rows, as
 * one statement so neither can happen without the other. Only rows this run
 * actually priced are charged, so a concurrent run cannot count one twice. The
 * pools and windows are the gateway's (`SpendKeys` in its domain package); the
 * ordered insert takes counter locks in a stable order.
 */
function priceAndCharge(values: SQL[]): SQL {
	return sql`
		with priced as (
			update ${requestLog} set cost_usd = v.cost, context_tier = v.tier
			from (values ${sql.join(values, sql`, `)}) as v(id, cost, tier)
			where ${requestLog.id} = v.id and ${requestLog.costUsd} is null
			returning ${requestLog.teamId}, ${requestLog.projectId}, ${requestLog.tokenId},
				${requestLog.createdAt}, ${requestLog.costUsd}
		), charged as (
			insert into ${spendCounter} (scope_type, scope_id, budget_window, window_start, spent_usd)
			select pool.scope_type, pool.scope_id, w.name,
				date_trunc(w.name, priced.created_at, 'UTC'), sum(priced.cost_usd)
			from priced
			cross join lateral (values
				('organization', 'organization'),
				('team', priced.team_id::text),
				('project', priced.project_id::text),
				('token', priced.token_id::text)
			) as pool(scope_type, scope_id)
			cross join (values ('day'), ('month')) as w(name)
			group by 1, 2, 3, 4
			having sum(priced.cost_usd) > 0
			order by 1, 2, 3, 4
			on conflict (scope_type, scope_id, budget_window, window_start)
			do update set spent_usd = ${spendCounter.spentUsd} + excluded.spent_usd
		)
		select count(*)::int as count from priced
	`;
}

/**
 * Cost every visible unpriced request whose model has a price now. Returns how
 * many rows were updated. Works in batches; a row only matches until it is
 * priced, so each pass shrinks the set and the loop ends.
 */
export async function backfillMissingCosts(visibility: Visibility): Promise<number> {
	const prices = await getEffectivePriceMap();
	const { models } = await unpricedSummary(visibility);
	const targets = models.filter((m) => m.priceable).map((m) => m.model);
	if (targets.length === 0) return 0;

	let updated = 0;
	for (;;) {
		const batch = await db
			.select({
				id: requestLog.id,
				model: requestLog.model,
				inputTokens: requestLog.inputTokens,
				outputTokens: requestLog.outputTokens,
				cacheRead: requestLog.cacheReadTokens,
				cacheWrite: requestLog.cacheWriteTokens
			})
			.from(requestLog)
			.where(and(unpriced(visibility), inArray(requestLog.model, targets)))
			.limit(BATCH_SIZE);
		if (batch.length === 0) break;

		const values = batch.map((r) => {
			const price = resolvePrice(prices, r.model!)!;
			const prompt = r.inputTokens!;
			const cost = costFromPrice(
				price,
				prompt,
				r.outputTokens ?? 0,
				r.cacheRead ?? 0,
				r.cacheWrite ?? 0
			);
			const tier = contextTierForPromptTokens(price, prompt);
			return sql`(${r.id}::uuid, ${String(cost)}::numeric, ${tier}::text)`;
		});
		// postgres-js resolves `execute` to the row array
		const [result] = (await db.execute(priceAndCharge(values))) as unknown as { count: number }[];
		const count = Number(result?.count ?? 0);
		updated += count;
		// nothing changed (rows priced concurrently): stop rather than spin
		if (count === 0) break;
	}
	return updated;
}
