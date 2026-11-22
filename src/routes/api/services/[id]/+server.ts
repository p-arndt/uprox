import type { RequestHandler } from './$types';
import { deprecatedAlias } from '#lib/server/api/deprecated-alias.ts';
import { PATCH as patchProject, DELETE as deleteProject } from '../../projects/[id]/+server';

// Pre-rename path for /api/projects/[id]. Kept for one major version.
export const PATCH: RequestHandler = deprecatedAlias(
	patchProject,
	'/api/services',
	'/api/projects'
);
export const DELETE: RequestHandler = deprecatedAlias(
	deleteProject,
	'/api/services',
	'/api/projects'
);
