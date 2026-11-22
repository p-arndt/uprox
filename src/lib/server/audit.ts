import { db } from '#lib/server/db/index.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import type { ContextTier } from '#lib/server/providers.ts';

export interface AuditEntry {
	action: string;
	status: 'allow' | 'deny' | 'error' | 'ok';
	projectId?: string | null;
	/** the project's team when the row was written, so team spend sums stay index-only */
	teamId?: string | null;
	environmentId?: string | null;
	tokenId?: string | null;
	provider?: string | null;
	model?: string | null;
	statusCode?: number | null;
	costUsd?: number | null;
	savedUsd?: number | null;
	/** LLM tokens consumed (prompt / completion), as reported by the upstream */
	inputTokens?: number | null;
	outputTokens?: number | null;
	/** for cache hits: tokens the original (miss) request consumed — saved by replay */
	savedInputTokens?: number | null;
	savedOutputTokens?: number | null;
	/** input tokens the upstream provider served from its own prompt cache (cache read) */
	providerCachedTokens?: number | null;
	/** input tokens written to the provider's prompt cache (Anthropic cache creation) */
	cacheWriteTokens?: number | null;
	/** the rate card the request billed against; null when nothing was priced */
	contextTier?: ContextTier | null;
	latencyMs?: number | null;
	ip?: string | null;
	detail?: string | null;
	/**
	 * The signed-in user behind an admin action. Gateway traffic and system jobs
	 * leave it NULL, which is what the Activity table reads as "System".
	 */
	actorUserId?: string | null;
}

/** Anything that can run the audit insert: the pool itself or an open transaction. */
export type AuditExecutor = Pick<typeof db, 'insert'>;

/** An optional column value, stored as NULL when absent. */
const orNull = <T>(value: T | null | undefined): T | null => value ?? null;

/**
 * Append a row to the audit trail through `executor`, throwing on failure.
 * Use this inside a transaction so a failed audit write rolls the whole unit of
 * work back — a swallowed error would leave the transaction aborted and its
 * commit silently discarded. Returns the new row's id.
 */
export async function insertAudit(executor: AuditExecutor, entry: AuditEntry): Promise<string> {
	const [row] = await executor
		.insert(auditLog)
		.values({
			action: entry.action,
			status: entry.status,
			projectId: orNull(entry.projectId),
			teamId: orNull(entry.teamId),
			environmentId: orNull(entry.environmentId),
			tokenId: orNull(entry.tokenId),
			provider: orNull(entry.provider),
			model: orNull(entry.model),
			statusCode: orNull(entry.statusCode),
			costUsd: entry.costUsd != null ? entry.costUsd.toFixed(6) : null,
			savedUsd: entry.savedUsd != null ? entry.savedUsd.toFixed(6) : null,
			inputTokens: orNull(entry.inputTokens),
			outputTokens: orNull(entry.outputTokens),
			savedInputTokens: orNull(entry.savedInputTokens),
			savedOutputTokens: orNull(entry.savedOutputTokens),
			providerCachedTokens: orNull(entry.providerCachedTokens),
			cacheWriteTokens: orNull(entry.cacheWriteTokens),
			contextTier: orNull(entry.contextTier),
			latencyMs: orNull(entry.latencyMs),
			ip: orNull(entry.ip),
			detail: orNull(entry.detail),
			actorUserId: orNull(entry.actorUserId)
		})
		.returning({ id: auditLog.id });
	if (!row) throw new Error('Audit insert returned no row');
	return row.id;
}

/**
 * Append a row to the audit trail. Never throws — auditing must not break the
 * request it is recording. Returns the new row's id (or null if the insert
 * failed).
 */
export async function audit(entry: AuditEntry): Promise<string | null> {
	try {
		return await insertAudit(db, entry);
	} catch (err) {
		console.error('[audit] failed to write entry', err);
		return null;
	}
}
