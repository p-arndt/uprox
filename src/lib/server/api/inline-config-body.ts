/**
 * JSON parsing of the inline limit & access overrides shared by projects and
 * tokens. Same tri-state convention as parse-config.ts (absent = unchanged,
 * null = inherit), but invalid values are rejected with a 400 instead of being
 * silently dropped. `allowedModels` is parsed by the caller because its column
 * differs between projects (nullable) and tokens (non-null).
 */
import type { InlineConfigInput } from '#lib/server/inline-config.ts';
import {
	definedOnly,
	optionalNumber,
	optionalString,
	optionalStringArray,
	type JsonBody
} from '#lib/server/api/fields.ts';
import { badRequest } from '#lib/server/api/errors.ts';
import { modelPatternsError } from '#lib/model-patterns.ts';

/** Passes a parsed model allowlist through, rejecting patterns the matcher can't honor. */
export function checkedModelPatterns<T extends string[] | null | undefined>(list: T): T {
	const err = list ? modelPatternsError(list) : null;
	if (err) throw badRequest(err, 'allowedModels');
	return list;
}

export type InlineConfigBody = Omit<InlineConfigInput, 'allowedModels'>;

/**
 * Templates are copied into the inline fields by the forms and never linked, so a
 * request that still names one is refused rather than silently ignored.
 */
export function rejectTemplateLink(body: JsonBody): void {
	for (const key of ['templateId', 'policyId']) {
		if (key in body) {
			throw badRequest(
				'templates are applied by copying their values; send the limit fields instead',
				key
			);
		}
	}
}

export function parseInlineConfigBody(body: JsonBody): InlineConfigBody {
	rejectTemplateLink(body);
	return definedOnly<InlineConfigBody>({
		allowedProviders: optionalStringArray(body, 'allowedProviders'),
		preferredProvider: optionalString(body, 'preferredProvider'),
		rateLimitPerMinute: optionalNumber(body, 'rateLimitPerMinute', { integer: true }),
		dailyBudgetUsd: optionalNumber(body, 'dailyBudgetUsd'),
		monthlyBudgetUsd: optionalNumber(body, 'monthlyBudgetUsd'),
		cacheTtlSeconds: optionalNumber(body, 'cacheTtlSeconds', { integer: true })
	});
}
