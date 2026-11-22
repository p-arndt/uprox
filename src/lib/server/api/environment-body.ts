/**
 * Request body parsing for /api/projects/[id]/environments. Only the fields
 * listed here are read; unknown keys are ignored.
 */
import type { createEnvironment, updateEnvironment } from '#lib/server/environments.ts';
import {
	definedOnly,
	optionalString,
	optionalStringArray,
	optionalUuid,
	requireSomeField,
	requiredString,
	type JsonBody
} from '#lib/server/api/fields.ts';
import { checkedModelPatterns, parseInlineConfigBody } from '#lib/server/api/inline-config-body.ts';
import { badRequest } from '#lib/server/api/errors.ts';
import { isValidEnvironmentSlug } from '#lib/features/environments/environment-slug.ts';

export type EnvironmentCreateInput = Parameters<typeof createEnvironment>[1];
export type EnvironmentPatch = Parameters<typeof updateEnvironment>[2];

/** POST /api/projects/[id]/environments. `slug` defaults to the slugified name. */
export function parseEnvironmentCreate(body: JsonBody): EnvironmentCreateInput {
	const slug = optionalString(body, 'slug')?.trim() || undefined;
	if (slug !== undefined && !isValidEnvironmentSlug(slug)) {
		throw badRequest('slug must be lowercase letters, digits and dashes', 'slug');
	}
	return {
		...parseInlineConfigBody(body),
		...definedOnly({
			allowedModels: checkedModelPatterns(optionalStringArray(body, 'allowedModels'))
		}),
		name: requiredString(body, 'name').trim(),
		slug,
		providerSecretId: optionalUuid(body, 'providerSecretId') ?? null
	};
}

/**
 * PATCH /api/projects/[id]/environments/[envId]. `null` clears the pinned provider
 * secret and inline overrides. The slug is fixed after creation.
 */
export function parseEnvironmentPatch(body: JsonBody): EnvironmentPatch {
	const patch = definedOnly<EnvironmentPatch>({
		...parseInlineConfigBody(body),
		allowedModels: checkedModelPatterns(optionalStringArray(body, 'allowedModels')),
		name: body.name === undefined ? undefined : requiredString(body, 'name').trim(),
		providerSecretId: optionalUuid(body, 'providerSecretId')
	});
	requireSomeField(patch);
	return patch;
}
