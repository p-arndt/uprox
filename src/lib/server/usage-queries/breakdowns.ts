/** Fixed-shape usage breakdowns by model, provider, project and token. */
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { project, machineToken, auditLog } from '#lib/server/db/schema.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';
import {
	usageConds,
	type UsageNarrow,
	type Visibility
} from '#lib/server/usage-queries/predicates.ts';

export interface ModelUsage {
	model: string;
	provider: string | null;
	requests: number;
	costUsd: number;
	denied: number;
	inputTokens: number;
	outputTokens: number;
}

/**
 * Gateway traffic grouped by model over the window, busiest first. Powers the
 * "usage by model" breakdown on the usage page and (with `projectId`) the
 * per-project detail page.
 */
export async function orgUsageByModel(
	range: ResolvedRange,
	opts: UsageNarrow & { visible: Visibility | null; limit?: number }
): Promise<ModelUsage[]> {
	const rows = await db
		.select({
			model: auditLog.model,
			// a model is served by a single provider; max() picks a stable non-null id
			provider: sql<string | null>`max(${auditLog.provider})`,
			requests: sql<number>`count(*)::int`,
			cost: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)::text`,
			denied: sql<number>`(count(*) filter (where ${auditLog.status} = 'deny'))::int`,
			inputTokens: sql<number>`coalesce(sum(${auditLog.inputTokens}), 0)::bigint`,
			outputTokens: sql<number>`coalesce(sum(${auditLog.outputTokens}), 0)::bigint`
		})
		.from(auditLog)
		.where(and(sql`${auditLog.model} is not null`, ...usageConds(range, opts.visible, opts)))
		.groupBy(auditLog.model)
		.orderBy(desc(sql`count(*)`))
		.limit(opts.limit ?? 50);

	return rows.map((r) => ({
		model: r.model as string,
		provider: r.provider,
		requests: Number(r.requests ?? 0),
		costUsd: Number(r.cost ?? 0),
		denied: Number(r.denied ?? 0),
		inputTokens: Number(r.inputTokens ?? 0),
		outputTokens: Number(r.outputTokens ?? 0)
	}));
}

export interface ProviderUsage {
	provider: string;
	requests: number;
	costUsd: number;
	denied: number;
	inputTokens: number;
	outputTokens: number;
}

/**
 * Gateway traffic grouped by upstream provider over the window, busiest first.
 * Coarser than the by-model breakdown — answers "where is the spend landing,
 * OpenAI vs Anthropic vs Azure" at a glance. Rows with no recorded provider
 * (e.g. denials before routing) are dropped.
 */
export async function orgUsageByProvider(
	range: ResolvedRange,
	opts: UsageNarrow & { visible: Visibility | null }
): Promise<ProviderUsage[]> {
	const rows = await db
		.select({
			provider: auditLog.provider,
			requests: sql<number>`count(*)::int`,
			cost: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)::text`,
			denied: sql<number>`(count(*) filter (where ${auditLog.status} = 'deny'))::int`,
			inputTokens: sql<number>`coalesce(sum(${auditLog.inputTokens}), 0)::bigint`,
			outputTokens: sql<number>`coalesce(sum(${auditLog.outputTokens}), 0)::bigint`
		})
		.from(auditLog)
		.where(and(sql`${auditLog.provider} is not null`, ...usageConds(range, opts.visible, opts)))
		.groupBy(auditLog.provider)
		.orderBy(desc(sql`count(*)`));

	return rows.map((r) => ({
		provider: r.provider as string,
		requests: Number(r.requests ?? 0),
		costUsd: Number(r.cost ?? 0),
		denied: Number(r.denied ?? 0),
		inputTokens: Number(r.inputTokens ?? 0),
		outputTokens: Number(r.outputTokens ?? 0)
	}));
}

export interface ProjectUsage {
	projectId: string | null;
	projectName: string | null;
	requests: number;
	costUsd: number;
	denied: number;
	inputTokens: number;
	outputTokens: number;
	savedInputTokens: number;
	savedOutputTokens: number;
	/** input tokens this project had served from the upstream provider's prompt cache */
	providerCachedTokens: number;
}

/**
 * Gateway traffic grouped by the calling project over the window, busiest first.
 * Requests whose project was since deleted group under a null id.
 */
export async function orgUsageByProject(
	range: ResolvedRange,
	visible: Visibility | null,
	narrow: UsageNarrow = {}
): Promise<ProjectUsage[]> {
	const rows = await db
		.select({
			projectId: auditLog.projectId,
			projectName: sql<string | null>`max(${project.name})`,
			requests: sql<number>`count(*)::int`,
			cost: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)::text`,
			denied: sql<number>`(count(*) filter (where ${auditLog.status} = 'deny'))::int`,
			inputTokens: sql<number>`coalesce(sum(${auditLog.inputTokens}), 0)::bigint`,
			outputTokens: sql<number>`coalesce(sum(${auditLog.outputTokens}), 0)::bigint`,
			savedInputTokens: sql<number>`coalesce(sum(${auditLog.savedInputTokens}), 0)::bigint`,
			savedOutputTokens: sql<number>`coalesce(sum(${auditLog.savedOutputTokens}), 0)::bigint`,
			providerCachedTokens: sql<number>`coalesce(sum(${auditLog.providerCachedTokens}), 0)::bigint`
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.where(and(...usageConds(range, visible, narrow)))
		.groupBy(auditLog.projectId)
		.orderBy(desc(sql`count(*)`));

	return rows.map((r) => ({
		projectId: r.projectId,
		projectName: r.projectName,
		requests: Number(r.requests ?? 0),
		costUsd: Number(r.cost ?? 0),
		denied: Number(r.denied ?? 0),
		inputTokens: Number(r.inputTokens ?? 0),
		outputTokens: Number(r.outputTokens ?? 0),
		savedInputTokens: Number(r.savedInputTokens ?? 0),
		savedOutputTokens: Number(r.savedOutputTokens ?? 0),
		providerCachedTokens: Number(r.providerCachedTokens ?? 0)
	}));
}

export interface TokenUsage {
	tokenId: string | null;
	tokenName: string | null;
	tokenDisplay: string | null;
	projectName: string | null;
	requests: number;
	costUsd: number;
	denied: number;
	inputTokens: number;
	outputTokens: number;
}

/**
 * Gateway traffic grouped by the calling machine token over the window, busiest
 * first. Lets operators see which individual API key is driving spend (a project
 * can carry multiple tokens; a leaked one would stand out here long before the
 * per-project total looks unusual). Revoked tokens are still surfaced so
 * historical activity remains attributable. With `projectId`, scopes to the
 * tokens of one project for the detail page.
 */
export async function orgUsageByToken(
	range: ResolvedRange,
	opts: UsageNarrow & { visible: Visibility | null; limit?: number }
): Promise<TokenUsage[]> {
	const rows = await db
		.select({
			tokenId: auditLog.tokenId,
			tokenName: sql<string | null>`max(${machineToken.name})`,
			tokenDisplay: sql<string | null>`max(${machineToken.display})`,
			projectName: sql<string | null>`max(${project.name})`,
			requests: sql<number>`count(*)::int`,
			cost: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)::text`,
			denied: sql<number>`(count(*) filter (where ${auditLog.status} = 'deny'))::int`,
			inputTokens: sql<number>`coalesce(sum(${auditLog.inputTokens}), 0)::bigint`,
			outputTokens: sql<number>`coalesce(sum(${auditLog.outputTokens}), 0)::bigint`
		})
		.from(auditLog)
		.leftJoin(machineToken, eq(machineToken.id, auditLog.tokenId))
		.leftJoin(project, eq(project.id, machineToken.projectId))
		.where(and(sql`${auditLog.tokenId} is not null`, ...usageConds(range, opts.visible, opts)))
		.groupBy(auditLog.tokenId)
		.orderBy(desc(sql`count(*)`))
		.limit(opts.limit ?? 50);

	return rows.map((r) => ({
		tokenId: r.tokenId,
		tokenName: r.tokenName,
		tokenDisplay: r.tokenDisplay,
		projectName: r.projectName,
		requests: Number(r.requests ?? 0),
		costUsd: Number(r.cost ?? 0),
		denied: Number(r.denied ?? 0),
		inputTokens: Number(r.inputTokens ?? 0),
		outputTokens: Number(r.outputTokens ?? 0)
	}));
}
