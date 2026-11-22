/**
 * The Models catalog: the effective price list joined with what the caller may
 * see of this month's traffic, and whether each model's provider has a key.
 *
 * Traffic is attributed to a catalog row by longest-prefix match, the rule the
 * gateway bills with, so a dated name such as "gpt-4o-2024-08-06" counts toward
 * the "gpt-4o" row. Visibility and the scope switcher narrow the same audit rows
 * as the Costs page, through the shared usage predicate.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, project, providerSecret } from '#lib/server/db/schema.ts';
import type { Visibility } from '#lib/permissions.ts';
import { listEffectiveModelPrices, type EffectiveModelPrice } from '#lib/server/pricing.ts';
import { usageConds, type UsageNarrow } from '#lib/server/usage-queries/predicates.ts';
import { resolveUsageRange, type ResolvedRange } from '#lib/features/usage/range.ts';
import { inferProviderId } from '#lib/features/pricing/pricing.ts';

export interface CatalogModel extends EffectiveModelPrice {
	/** the stored provider, else the one inferred from the model name */
	providerId: string | null;
	/** a provider secret exists for this model's provider */
	hasKey: boolean;
	/** gateway requests this month, in scope */
	requests: number;
	/** spend this month, in scope, in USD */
	spend: number;
}

/** One project's share of a model's traffic this month. */
export interface ModelProjectUsage {
	projectId: string | null;
	projectName: string | null;
	requests: number;
	spend: number;
}

/** A usage row already attributed to a catalog model. */
export interface AttributedLine extends ModelProjectUsage {
	/** the catalog model it counts toward */
	model: string;
}

/**
 * Gateway traffic this month that no price row covers. It has no cost figure
 * until a price is added, so the catalog lists it apart from the priced models.
 */
export interface UnpricedModel {
	/** the model name as the gateway recorded it */
	model: string;
	/** the provider inferred from the name, so the add dialog can preselect it */
	providerId: string | null;
	requests: number;
	/** spend recorded for it this month, in USD */
	spend: number;
}

export interface ModelCatalog {
	models: CatalogModel[];
	lines: AttributedLine[];
	unpriced: UnpricedModel[];
}

/**
 * Longest-prefix match of a usage model name against the catalog keys, the same
 * rule as `resolvePrice`. Returns the catalog's own spelling of the key.
 */
function attribute(keys: Map<string, string>, sortedLower: string[], model: string): string | null {
	const m = model.toLowerCase();
	if (keys.has(m)) return keys.get(m)!;
	const prefix = sortedLower.find((k) => m.startsWith(k));
	return prefix === undefined ? null : keys.get(prefix)!;
}

/** Gateway traffic grouped by the raw model name and project, in scope. */
async function rawUsage(visible: Visibility | null, narrow: UsageNarrow, range: ResolvedRange) {
	return db
		.select({
			model: auditLog.model,
			projectId: auditLog.projectId,
			projectName: project.name,
			requests: sql<number>`count(*)::int`,
			spend: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)::text`
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.where(and(...usageConds(range, visible, narrow)))
		.groupBy(auditLog.model, auditLog.projectId, project.name);
}

/**
 * The catalog for the caller, sorted by model name. `range` defaults to the
 * current calendar month, which is what the list and the project breakdown show.
 */
export async function loadModelCatalog(
	visible: Visibility | null,
	narrow: UsageNarrow = {},
	range: ResolvedRange = resolveUsageRange('this-month')
): Promise<ModelCatalog> {
	const [prices, raw, secrets] = await Promise.all([
		listEffectiveModelPrices(),
		rawUsage(visible, narrow, range),
		db.selectDistinct({ provider: providerSecret.provider }).from(providerSecret)
	]);

	const keys = new Map(prices.map((p) => [p.model.toLowerCase(), p.model] as const));
	const sortedLower = [...keys.keys()].sort((a, b) => b.length - a.length);
	const lines: AttributedLine[] = [];
	const unpricedByName = new Map<string, UnpricedModel>();
	for (const row of raw) {
		if (!row.model) continue;
		const model = attribute(keys, sortedLower, row.model);
		if (model === null) {
			const key = row.model.toLowerCase();
			const entry = unpricedByName.get(key) ?? {
				model: row.model,
				providerId: inferProviderId(row.model),
				requests: 0,
				spend: 0
			};
			entry.requests += row.requests;
			entry.spend += Number(row.spend);
			unpricedByName.set(key, entry);
			continue;
		}
		lines.push({
			model,
			projectId: row.projectId,
			projectName: row.projectName,
			requests: row.requests,
			spend: Number(row.spend)
		});
	}

	const configured = new Set(secrets.map((s) => s.provider));
	const models = prices
		.map((p): CatalogModel => {
			const providerId = p.provider ?? inferProviderId(p.model);
			const own = lines.filter((l) => l.model === p.model);
			return {
				...p,
				providerId,
				hasKey: providerId !== null && configured.has(providerId),
				requests: own.reduce((sum, l) => sum + l.requests, 0),
				spend: own.reduce((sum, l) => sum + l.spend, 0)
			};
		})
		.sort((a, b) => a.model.localeCompare(b.model));

	const unpriced = [...unpricedByName.values()].sort((a, b) => b.spend - a.spend);

	return { models, lines, unpriced };
}

/** The projects that sent one model's traffic, biggest spend first. */
export function projectUsageFor(lines: AttributedLine[], model: string): ModelProjectUsage[] {
	const byProject = new Map<string | null, ModelProjectUsage>();
	for (const line of lines) {
		if (line.model !== model) continue;
		const key = line.projectId;
		const row = byProject.get(key) ?? {
			projectId: line.projectId,
			projectName: line.projectName,
			requests: 0,
			spend: 0
		};
		row.requests += line.requests;
		row.spend += line.spend;
		byProject.set(key, row);
	}
	return [...byProject.values()].sort((a, b) => b.spend - a.spend);
}
