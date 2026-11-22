/**
 * Request body parsing for /api/projects. Only the fields listed here are read;
 * unknown keys are ignored.
 */
import type { createProject, updateProject } from '#lib/server/projects.ts';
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

/** The team is optional: the route falls back to the caller's default team. */
export type ProjectCreateInput = Omit<Parameters<typeof createProject>[0], 'teamId'> & {
	teamId?: string;
};
export type ProjectPatch = Parameters<typeof updateProject>[1];

/** POST /api/projects. `teamId` picks the owning team; omit it to use the default. */
export function parseProjectCreate(body: JsonBody): ProjectCreateInput {
	return {
		...parseInlineConfigBody(body),
		...definedOnly({
			allowedModels: checkedModelPatterns(optionalStringArray(body, 'allowedModels'))
		}),
		name: requiredString(body, 'name').trim(),
		type: optionalString(body, 'type')?.trim() || undefined,
		description: optionalString(body, 'description') ?? undefined,
		teamId: optionalUuid(body, 'teamId', { nullable: false }) ?? undefined
	};
}

/** PATCH /api/projects/[id]. `null` clears description and inline overrides. */
export function parseProjectPatch(body: JsonBody): ProjectPatch {
	const patch = definedOnly<ProjectPatch>({
		...parseInlineConfigBody(body),
		allowedModels: checkedModelPatterns(optionalStringArray(body, 'allowedModels')),
		name: body.name === undefined ? undefined : requiredString(body, 'name').trim(),
		type: body.type === undefined ? undefined : requiredString(body, 'type').trim(),
		description: optionalString(body, 'description'),
		teamId: optionalUuid(body, 'teamId', { nullable: false })
	});
	requireSomeField(patch);
	return patch;
}
