/** Traffic by time, model and project (or token) at once, for the overview. */
import { inArray, sql } from 'drizzle-orm';
import { m } from '#lib/paraglide/messages.js';
import { NULL_VALUE, OTHERS_KEY } from '#lib/features/usage/group.ts';
import {
	BEFORE,
	windowStart,
	type Entry,
	type OverviewRange,
	type OverviewUsage,
	type Second
} from '#lib/features/overview/usage-cells.ts';
import { db } from '#lib/server/db/index.ts';
import { project, requestLog, token } from '#lib/server/db/schema.ts';
import { DIMENSION_SQL, usageWhere } from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';

/** The most rows of a list; what is spent on the rest is added up as "Others". */
const TOP = 8;

async function secondNames(second: Second, ids: string[]): Promise<Map<string, string>> {
	if (ids.length === 0) return new Map();
	const table = second === 'project' ? project : token;
	const rows = await db
		.select({ id: table.id, name: table.name })
		.from(table)
		.where(inArray(table.id, ids));
	return new Map(rows.map(({ id, name }) => [id, name]));
}

/**
 * The window and the same stretch of the period before it, so that a period that is still
 * running is compared with one of equal length.
 */
export async function overviewUsage(
	visibility: Visibility,
	range: OverviewRange,
	second: Second,
	now = new Date()
): Promise<OverviewUsage> {
	const start = windowStart(range, now);
	const span = range.points * range.stepMs;
	const from = new Date(start.getTime() - span).toISOString();
	const until = new Date(now.getTime() - span).toISOString();

	const rows = await db.execute<{
		bucket: number;
		model: string;
		second: string;
		spend: string;
		requests: number;
		failed: number;
	}>(sql`
		with cells as materialized (
			select
				case
					when ${requestLog.createdAt} < ${start.toISOString()}::timestamptz then ${BEFORE}::int
					else floor(
						extract(epoch from ${requestLog.createdAt} - ${start.toISOString()}::timestamptz)
						/ ${range.stepMs / 1000}::int
					)::int
				end as bucket,
				${DIMENSION_SQL.model.value} as model,
				${DIMENSION_SQL[second].value} as second,
				coalesce(sum(${requestLog.costUsd}), 0) as spend,
				count(*) as requests,
				count(*) filter (where ${requestLog.status} <> 'ok') as failed
			from ${requestLog}
			where ${usageWhere(visibility, { key: 'custom', start: new Date(from), end: now })}
				and (
					${requestLog.createdAt} >= ${start.toISOString()}::timestamptz
					or ${requestLog.createdAt} < ${until}::timestamptz
				)
			group by 1, 2, 3
		),
		models as (
			select model, row_number() over (order by sum(spend) desc, sum(requests) desc, model) as place
			from cells where bucket <> ${BEFORE}::int group by model
		),
		seconds as (
			select second, row_number() over (order by sum(spend) desc, sum(requests) desc, second) as place
			from cells where bucket <> ${BEFORE}::int group by second
		)
		select
			cells.bucket,
			case when models.place <= ${TOP}::int then cells.model else ${OTHERS_KEY}::text end as model,
			case when seconds.place <= ${TOP}::int then cells.second else ${OTHERS_KEY}::text end as second,
			sum(cells.spend)::text as spend,
			sum(cells.requests)::int as requests,
			sum(cells.failed)::int as failed
		from cells
		left join models using (model)
		left join seconds using (second)
		group by 1, 2, 3
	`);

	const cells = rows.map((r) => ({
		bucket: Number(r.bucket),
		model: r.model,
		second: r.second,
		Spend: Number(r.spend),
		Requests: Number(r.requests),
		Failed: Number(r.failed)
	}));
	const shown = cells.filter((cell) => cell.bucket !== BEFORE);
	const seconds = [...new Set(shown.map((cell) => cell.second))];
	const names = await secondNames(
		second,
		seconds.filter((key) => key !== OTHERS_KEY)
	);
	// Named when the page is built, not in the query cache, so the names follow the reader's language.
	const nameSecond = (key: string): Entry => ({
		key,
		label:
			key === OTHERS_KEY
				? m.usage_others()
				: (names.get(key) ??
					(second === 'project' ? m.usage_deleted_project() : m.usage_deleted_token()))
	});
	const nameModel = (key: string): Entry => ({
		key,
		label: key === OTHERS_KEY ? m.usage_others() : key === NULL_VALUE ? m.usage_no_model() : key
	});
	return {
		range: range.key,
		start: start.toISOString(),
		models: [...new Set(shown.map((cell) => cell.model))].map(nameModel),
		seconds: seconds.map(nameSecond),
		cells
	};
}
