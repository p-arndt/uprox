/**
 * Request body parsing for /api/templates. Only the fields listed here are read;
 * any other key in the body (e.g. `id`, `createdAt`) is ignored.
 */
import type { createTemplate, updateTemplate } from '#lib/server/templates.ts';
import {
	definedOnly,
	optionalNumber,
	optionalString,
	optionalStringArray,
	requireSomeField,
	requiredString,
	type JsonBody
} from '#lib/server/api/fields.ts';
import { checkedModelPatterns } from '#lib/server/api/inline-config-body.ts';

export type TemplateCreateInput = Parameters<typeof createTemplate>[0];
export type TemplatePatch = Parameters<typeof updateTemplate>[1];

/** POST /api/templates. Absent (or null) limits fall back to the column defaults. */
export function parseTemplateCreate(body: JsonBody): TemplateCreateInput {
	return {
		name: requiredString(body, 'name').trim(),
		allowedProviders: optionalStringArray(body, 'allowedProviders') ?? [],
		allowedModels: checkedModelPatterns(optionalStringArray(body, 'allowedModels')) ?? [],
		preferredProvider: optionalString(body, 'preferredProvider') ?? null,
		rateLimitPerMinute: optionalNumber(body, 'rateLimitPerMinute', { integer: true }) ?? 0,
		dailyBudgetUsd: optionalNumber(body, 'dailyBudgetUsd') ?? 0,
		monthlyBudgetUsd: optionalNumber(body, 'monthlyBudgetUsd') ?? 0,
		// null/absent = inherit the instance default; a number overrides it
		cacheTtlSeconds: optionalNumber(body, 'cacheTtlSeconds', { integer: true }) ?? null
	};
}

/**
 * PATCH /api/templates/[id]. Only accepted fields that are present are updated.
 * Non-nullable columns reject `null`; `preferredProvider` and `cacheTtlSeconds`
 * accept `null` to clear back to "inherit".
 */
export function parseTemplatePatch(body: JsonBody): TemplatePatch {
	const patch = definedOnly<TemplatePatch>({
		name: body.name === undefined ? undefined : requiredString(body, 'name').trim(),
		allowedProviders: optionalStringArray(body, 'allowedProviders', { nullable: false }),
		allowedModels: checkedModelPatterns(
			optionalStringArray(body, 'allowedModels', { nullable: false })
		),
		preferredProvider: optionalString(body, 'preferredProvider'),
		rateLimitPerMinute: optionalNumber(body, 'rateLimitPerMinute', {
			integer: true,
			nullable: false
		}),
		dailyBudgetUsd: optionalNumber(body, 'dailyBudgetUsd', { nullable: false }),
		monthlyBudgetUsd: optionalNumber(body, 'monthlyBudgetUsd', { nullable: false }),
		cacheTtlSeconds: optionalNumber(body, 'cacheTtlSeconds', { integer: true })
	});
	requireSomeField(patch);
	return patch;
}
