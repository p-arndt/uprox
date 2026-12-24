/** What the limits editor needs besides the limits themselves. */
import { and, eq, gte, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { startOfUtcDay, startOfUtcMonth } from '#lib/features/budget/budget.ts';
import type { Access } from '#lib/server/access.ts';
import { listAliases } from '#lib/server/aliases.ts';
import { listConnections } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { requestLog, spendCounter } from '#lib/server/db/schema.ts';
import { gatewayModels } from '#lib/server/gateway-client.ts';

export interface LimitsEditorData {
	connections: { id: string; label: string; slug: string }[];
	/** null while the gateway cannot say which models exist */
	models: string[] | null;
	aliases: string[];
	/** null on a level that does not exist yet */
	spent: { daily: number; monthly: number } | null;
	/** requests of this month without a price, which no budget counts */
	unpriced: number;
}

export type LimitsTarget =
	| { type: 'organization' }
	/** null while the entity is being created */
	| { type: 'team' | 'project' | 'token'; id: string | null };

async function spentOf(target: LimitsTarget, now: Date): Promise<LimitsEditorData['spent']> {
	const id = target.type === 'organization' ? 'organization' : target.id;
	if (!id) return null;
	const rows = await db
		.select({ window: spendCounter.window, spent: spendCounter.spentUsd })
		.from(spendCounter)
		.where(
			and(
				eq(spendCounter.scopeType, target.type),
				eq(spendCounter.scopeId, id),
				or(
					and(eq(spendCounter.window, 'day'), eq(spendCounter.windowStart, startOfUtcDay(now))),
					and(eq(spendCounter.window, 'month'), eq(spendCounter.windowStart, startOfUtcMonth(now)))
				)
			)
		);
	const of = (window: string) => Number(rows.find((r) => r.window === window)?.spent ?? 0);
	return { daily: of('day'), monthly: of('month') };
}

async function unpricedOf(target: LimitsTarget, now: Date): Promise<number> {
	if (target.type !== 'organization' && !target.id) return 0;
	const columns = {
		team: requestLog.teamId,
		project: requestLog.projectId,
		token: requestLog.tokenId
	};
	const [row] = await db
		.select({ requests: sql<number>`count(*)::int` })
		.from(requestLog)
		.where(
			and(
				isNull(requestLog.costUsd),
				isNotNull(requestLog.inputTokens),
				gte(requestLog.createdAt, startOfUtcMonth(now)),
				target.type === 'organization' ? undefined : eq(columns[target.type], target.id!)
			)
		);
	return Number(row?.requests ?? 0);
}

/**
 * Checks no permission on the target: load the team, project or token through its
 * own module first, and call this only for someone who may read its limits.
 */
export async function limitsEditorData(
	access: Access,
	target: LimitsTarget,
	now = new Date()
): Promise<LimitsEditorData> {
	const [connections, models, aliases, spent, unpriced] = await Promise.all([
		listConnections(access),
		gatewayModels(),
		listAliases(access),
		spentOf(target, now),
		unpricedOf(target, now)
	]);
	return {
		connections: connections.map(({ id, label, slug }) => ({ id, label, slug })),
		models: models.status === 'ok' ? [...new Set(Object.values(models.data).flat())].sort() : null,
		aliases: aliases.map((a) => a.name),
		spent,
		unpriced
	};
}
