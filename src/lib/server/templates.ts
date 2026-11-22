/** Reusable limit & access templates. */
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { template } from '#lib/server/db/schema.ts';
import { audit } from '#lib/server/audit.ts';
import { getEffectivePriceMap } from '#lib/server/pricing.ts';

export function listTemplates() {
	return db.select().from(template).orderBy(desc(template.createdAt));
}

/**
 * Whether another template already uses this name (case-insensitive). Templates are
 * picked by name in the "Apply template" menus, so duplicates would be ambiguous.
 */
export async function templateNameTaken(name: string, exceptId?: string): Promise<boolean> {
	const [row] = await db
		.select({ id: template.id })
		.from(template)
		.where(
			and(
				sql`lower(${template.name}) = lower(${name.trim()})`,
				exceptId ? ne(template.id, exceptId) : undefined
			)
		)
		.limit(1);
	return !!row;
}

export const TEMPLATE_NAME_TAKEN = 'A template with this name already exists';

/** Model ids the instance knows (priced models), for suggestions and typo hints. */
export async function knownModelIds(): Promise<string[]> {
	return Object.keys(await getEffectivePriceMap()).sort();
}

export async function createTemplate(input: {
	name: string;
	allowedProviders?: string[];
	allowedModels?: string[];
	// "openai" | "azure" | null — preferred backend for the shared model namespace
	preferredProvider?: string | null;
	rateLimitPerMinute?: number;
	dailyBudgetUsd?: number;
	monthlyBudgetUsd?: number;
	// null = inherit instance default, 0 = off, >0 = override
	cacheTtlSeconds?: number | null;
}) {
	const [row] = await db
		.insert(template)
		.values({
			name: input.name,
			allowedProviders: input.allowedProviders ?? [],
			allowedModels: input.allowedModels ?? [],
			preferredProvider: input.preferredProvider ?? null,
			rateLimitPerMinute: input.rateLimitPerMinute ?? 0,
			dailyBudgetUsd: String(input.dailyBudgetUsd ?? 0),
			monthlyBudgetUsd: String(input.monthlyBudgetUsd ?? 0),
			cacheTtlSeconds: input.cacheTtlSeconds ?? null
		})
		.returning();
	return row;
}

export async function updateTemplate(
	id: string,
	patch: {
		name?: string;
		allowedProviders?: string[];
		allowedModels?: string[];
		preferredProvider?: string | null;
		rateLimitPerMinute?: number;
		dailyBudgetUsd?: number;
		monthlyBudgetUsd?: number;
		cacheTtlSeconds?: number | null;
	}
) {
	// numeric columns round-trip as strings in drizzle/pg
	const { dailyBudgetUsd, monthlyBudgetUsd, ...rest } = patch;
	const [row] = await db
		.update(template)
		.set({
			...rest,
			...(dailyBudgetUsd !== undefined ? { dailyBudgetUsd: String(dailyBudgetUsd) } : {}),
			...(monthlyBudgetUsd !== undefined ? { monthlyBudgetUsd: String(monthlyBudgetUsd) } : {})
		})
		.where(eq(template.id, id))
		.returning();
	return row ?? null;
}

/**
 * Delete a template and audit it. Returns whether a row was removed, so callers
 * can tell a stale id from a real deletion; nothing is audited for an unknown id.
 */
export async function deleteTemplate(actorUserId: string, id: string): Promise<boolean> {
	const [row] = await db
		.delete(template)
		.where(eq(template.id, id))
		.returning({ name: template.name });
	if (!row) return false;
	await audit({ action: 'template.delete', status: 'ok', detail: row.name, actorUserId });
	return true;
}
