/** The most recent gateway request, regardless of window. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import { usageWhere, type ScopeOpts } from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';

/**
 * When the last visible gateway request in scope happened, as an ISO string, or
 * null when there has never been one. Unbounded in time on purpose: it is what
 * an empty window points at, and the "has anything ever been proxied" check.
 */
export async function lastRequestAt(
	visibility: Visibility,
	opts: ScopeOpts = {}
): Promise<string | null> {
	const [row] = await db
		// mapWith: a raw aggregate would otherwise skip the column's Date mapping
		.select({ at: sql<Date | null>`max(${requestLog.createdAt})`.mapWith(requestLog.createdAt) })
		.from(requestLog)
		.where(usageWhere(visibility, null, opts));
	return row?.at ? row.at.toISOString() : null;
}
