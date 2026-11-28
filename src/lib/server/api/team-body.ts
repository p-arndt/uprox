/**
 * Request body parsing for /api/teams. Only the fields listed here are read;
 * unknown keys are ignored.
 */
import type { TeamInput, TeamPatch } from '#lib/server/teams.ts';
import type { TeamRole } from '#lib/permissions.ts';
import {
	definedOnly,
	optionalBoolean,
	requireSomeField,
	requiredString,
	isUuid,
	type JsonBody
} from '#lib/server/api/fields.ts';
import { parseInlineConfigBody } from '#lib/server/api/inline-config-body.ts';
import { badRequest } from '#lib/server/api/errors.ts';

/** `department`: a string, or null to clear it; absent leaves it unchanged. */
function optionalDepartment(body: JsonBody): string | null | undefined {
	const v = body.department;
	if (v === undefined || v === null) return v;
	if (typeof v !== 'string') throw badRequest('department must be a string or null', 'department');
	return v;
}

/** POST /api/teams. The name is required; department, limits and flags are optional. */
export function parseTeamCreate(body: JsonBody): TeamInput {
	return {
		...parseInlineConfigBody(body),
		name: requiredString(body, 'name').trim(),
		department: optionalDepartment(body),
		membersCanCreateTokens: optionalBoolean(body, 'membersCanCreateTokens', { nullable: false }),
		membersCanManageProjects: optionalBoolean(body, 'membersCanManageProjects', { nullable: false })
	};
}

/** PATCH /api/teams/[id]. `null` clears an inline limit; flags and name are not nullable. */
export function parseTeamPatch(body: JsonBody): TeamPatch {
	const patch = definedOnly<TeamPatch>({
		...parseInlineConfigBody(body),
		name: body.name === undefined ? undefined : requiredString(body, 'name').trim(),
		department: optionalDepartment(body),
		membersCanCreateTokens: optionalBoolean(body, 'membersCanCreateTokens', { nullable: false }),
		membersCanManageProjects: optionalBoolean(body, 'membersCanManageProjects', { nullable: false })
	});
	requireSomeField(patch);
	return patch;
}

/** The user and team role of a membership request. */
export function parseTeamMember(body: JsonBody): { userId: string; role: TeamRole } {
	const userId = requiredString(body, 'userId');
	if (!isUuid(userId)) throw badRequest('userId must be a uuid', 'userId');
	const role = requiredString(body, 'role');
	if (role !== 'admin' && role !== 'member') {
		throw badRequest("role must be 'admin' or 'member'", 'role');
	}
	return { userId, role };
}
