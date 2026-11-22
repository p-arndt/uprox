/** The most recent gateway request, regardless of window. */
import { and, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import type { UsageFilter } from '#lib/features/usage/group.ts';
import {
	filterCond,
	narrowConds,
	type UsageNarrow,
	type Visibility
} from '#lib/server/usage-queries/predicates.ts';
import { inVisibleAudit } from '#lib/server/visibility.ts';

/**
 * When the last gateway request in scope happened, as an ISO string, or null
 * when there has never been one. Unbounded in time on purpose: it is what an
 * empty window points at ("the traffic is further back than this") and, called
 * without scope or filters, the all-time "has anything ever been proxied" check.
 * `max(created_at)` reads the end of the created_at index rather than scanning.
 */
export async function lastRequestAt(
	opts: UsageNarrow & { visible: Visibility | null; filters?: UsageFilter[] }
): Promise<string | null> {
	const [row] = await db
		// mapWith: a raw aggregate would otherwise skip the column's Date mapping
		.select({ at: sql<Date | null>`max(${auditLog.createdAt})`.mapWith(auditLog.createdAt) })
		.from(auditLog)
		.where(
			and(
				sql`${auditLog.action} like 'gateway.%'`,
				inVisibleAudit(opts.visible),
				...narrowConds(opts),
				...(opts.filters ?? []).map(filterCond)
			)
		);
	return row?.at ? row.at.toISOString() : null;
}
