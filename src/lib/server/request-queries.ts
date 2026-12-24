/** Read side of the request log for the console. */
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog, project, team, token, providerConnection } from '#lib/server/db/schema.ts';
import { REQUEST_PAGE_SIZE, REQUEST_RANGES, type RequestFilter } from '#lib/request-view.ts';
import { visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

const STATUS_VALUES = { ok: 'ok', denied: 'deny', error: 'error' } as const;

/** Escape LIKE wildcards so a search for "50%" or "gpt_4" matches literally. */
function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function whereFor(visibility: Visibility, filter: RequestFilter): SQL | undefined {
	const conditions: (SQL | undefined)[] = [visibilityPredicate(visibility, requestLog)];
	if (filter.status) conditions.push(eq(requestLog.status, STATUS_VALUES[filter.status]));
	if (filter.teamId) conditions.push(eq(requestLog.teamId, filter.teamId));
	if (filter.projectId) conditions.push(eq(requestLog.projectId, filter.projectId));
	if (filter.tokenId) conditions.push(eq(requestLog.tokenId, filter.tokenId));
	if (filter.connectionId) conditions.push(eq(requestLog.connectionId, filter.connectionId));
	if (filter.environment) conditions.push(eq(requestLog.environment, filter.environment));
	if (filter.range) {
		conditions.push(
			sql`${requestLog.createdAt} >= now() - make_interval(hours => ${REQUEST_RANGES[filter.range]})`
		);
	}
	if (filter.q) {
		const pattern = `%${escapeLike(filter.q)}%`;
		conditions.push(
			sql`concat_ws(' ', ${requestLog.requestId}, ${requestLog.route}, ${requestLog.status}, ${requestLog.model}, ${requestLog.requestedModel}, ${requestLog.provider}, ${requestLog.environment}, ${requestLog.detail}, ${requestLog.ip}, ${team.name}, ${project.name}, ${token.name}, ${providerConnection.slug}) ilike ${pattern}`
		);
	}
	if (filter.cursor) {
		// Keyset on (created_at, id) read from the cursor row itself: a JS Date
		// would drop the microseconds Postgres stores and skip or repeat rows.
		conditions.push(
			sql`(${requestLog.createdAt}, ${requestLog.id}) < (select c.created_at, c.id from request_log c where c.id = ${filter.cursor})`
		);
	}
	return and(...conditions);
}

function selectRequests(visibility: Visibility, filter: RequestFilter, limit: number) {
	return (
		db
			.select({
				id: requestLog.id,
				requestId: requestLog.requestId,
				createdAt: requestLog.createdAt,
				endpoint: requestLog.endpoint,
				route: requestLog.route,
				status: requestLog.status,
				statusCode: requestLog.statusCode,
				teamId: requestLog.teamId,
				projectId: requestLog.projectId,
				tokenId: requestLog.tokenId,
				connectionId: requestLog.connectionId,
				environment: requestLog.environment,
				provider: requestLog.provider,
				requestedModel: requestLog.requestedModel,
				model: requestLog.model,
				costUsd: requestLog.costUsd,
				savedUsd: requestLog.savedUsd,
				inputTokens: requestLog.inputTokens,
				outputTokens: requestLog.outputTokens,
				cacheReadTokens: requestLog.cacheReadTokens,
				cacheWriteTokens: requestLog.cacheWriteTokens,
				latencyMs: requestLog.latencyMs,
				firstByteMs: requestLog.firstByteMs,
				streamed: requestLog.streamed,
				translated: requestLog.translated,
				ip: requestLog.ip,
				detail: requestLog.detail,
				teamName: team.name,
				projectName: project.name,
				tokenName: token.name,
				connectionLabel: providerConnection.label
			})
			.from(requestLog)
			// left joins: the log has no foreign keys, and a row must survive its entity
			.leftJoin(team, eq(team.id, requestLog.teamId))
			.leftJoin(project, eq(project.id, requestLog.projectId))
			.leftJoin(token, eq(token.id, requestLog.tokenId))
			.leftJoin(providerConnection, eq(providerConnection.id, requestLog.connectionId))
			.where(whereFor(visibility, filter))
			.orderBy(desc(requestLog.createdAt), desc(requestLog.id))
			.limit(limit)
	);
}

export type RequestRow = Awaited<ReturnType<typeof selectRequests>>[number];

export function listRequests(visibility: Visibility, limit = 100) {
	return selectRequests(visibility, {}, limit);
}

/**
 * One page of the filtered log, newest first. `nextCursor` is set only when
 * another page exists, found by reading one row past the page.
 */
export async function listRequestPage(
	visibility: Visibility,
	filter: RequestFilter,
	limit = REQUEST_PAGE_SIZE
): Promise<{ entries: RequestRow[]; nextCursor: string | null }> {
	const rows = await selectRequests(visibility, filter, limit + 1);
	const entries = rows.slice(0, limit);
	return {
		entries,
		nextCursor: rows.length > limit ? (entries.at(-1)?.id ?? null) : null
	};
}
