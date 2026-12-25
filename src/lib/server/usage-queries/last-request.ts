/** The most recent gateway request, regardless of window. */
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { project, requestLog, token } from '#lib/server/db/schema.ts';
import { usageWhere, type ScopeOpts } from '#lib/server/usage-queries/predicates.ts';
import { visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

/**
 * When the last visible gateway request in scope happened, as an ISO string, or
 * null when the log holds none. Unbounded in time on purpose: it is what an empty
 * window points at.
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

/**
 * Whether anything visible has ever been proxied. The log alone cannot tell, since the
 * retention period may have emptied it; a token remembers that it was used.
 */
export async function hasEverProxied(visibility: Visibility): Promise<boolean> {
	if ((await lastRequestAt(visibility)) !== null) return true;
	const [used] = await db
		.select({ id: token.id })
		.from(token)
		.innerJoin(project, eq(project.id, token.projectId))
		.where(
			and(
				isNotNull(token.lastUsedAt),
				visibilityPredicate(visibility, { teamId: project.teamId, projectId: project.id })
			)
		)
		.limit(1);
	return used !== undefined;
}
