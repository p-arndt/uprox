/** The record of who changed what in the console. */
import { and, desc, eq, gte, sql, type SQL } from 'drizzle-orm';
import type { Access, Actor } from '#lib/server/access.ts';
import { db, type Executor } from '#lib/server/db/index.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import { isId } from '#lib/server/input.ts';
import { visibilityPredicate } from '#lib/server/visibility.ts';

export interface AuditEntry {
	/** "<target>.<verb>", e.g. "token.create" */
	action: string;
	targetType: string;
	targetId?: string | null;
	targetName?: string | null;
	/** the scope the change belongs to; none for organization-wide changes */
	teamId?: string | null;
	projectId?: string | null;
	/** what changed, by name only: never a key, token or other secret */
	detail?: string | null;
}

/**
 * Writes an entry through the transaction of the change it describes and throws
 * on failure, so neither exists without the other. A null actor is uprox itself.
 */
export async function writeAudit(
	tx: Pick<Executor, 'insert'>,
	actor: Pick<Actor, 'userId' | 'email' | 'ip'> | null,
	entry: AuditEntry
): Promise<void> {
	await tx.insert(auditLog).values({
		...entry,
		actorUserId: actor?.userId,
		actorEmail: actor?.email,
		ip: actor?.ip
	});
}

export interface AuditFilter {
	/** free text over action, actor, target and detail */
	q?: string;
	targetType?: string;
	since?: Date;
	/** `nextCursor` of the previous page */
	cursor?: string;
}

export type AuditRow = typeof auditLog.$inferSelect;

export const AUDIT_PAGE_SIZE = 50;

/** Escape LIKE wildcards so a search for "50%" matches literally. */
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * One page, newest first. Needs `members.write` on the entry's scope,
 * because entries name people and their addresses;
 * organization-wide entries need it on the whole organization.
 */
export async function listAudit(
	access: Access,
	filter: AuditFilter = {},
	limit = AUDIT_PAGE_SIZE
): Promise<{ entries: AuditRow[]; nextCursor: string | null }> {
	const conditions: (SQL | undefined)[] = [
		visibilityPredicate(access.visibility('members.write'), auditLog)
	];
	if (filter.targetType) conditions.push(eq(auditLog.targetType, filter.targetType));
	if (filter.since) conditions.push(gte(auditLog.createdAt, filter.since));
	const q = filter.q?.trim();
	if (q) {
		conditions.push(
			sql`concat_ws(' ', ${auditLog.action}, ${auditLog.actorEmail}, ${auditLog.targetName}, ${auditLog.detail}) ilike ${`%${escapeLike(q)}%`}`
		);
	}
	if (isId(filter.cursor)) {
		// Read from the cursor row itself: a JS Date would drop the microseconds
		// Postgres stores and skip or repeat rows.
		conditions.push(
			sql`(${auditLog.createdAt}, ${auditLog.id}) < (select c.created_at, c.id from audit_log c where c.id = ${filter.cursor})`
		);
	}
	const rows = await db
		.select()
		.from(auditLog)
		.where(and(...conditions))
		.orderBy(desc(auditLog.createdAt), desc(auditLog.id))
		.limit(limit + 1);
	const entries = rows.slice(0, limit);
	return { entries, nextCursor: rows.length > limit ? (entries.at(-1)?.id ?? null) : null };
}
