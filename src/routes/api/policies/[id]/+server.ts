import type { RequestHandler } from './$types';
import { deprecatedAlias } from '#lib/server/api/deprecated-alias.ts';
import { PATCH as patchTemplate, DELETE as deleteTemplate } from '../../templates/[id]/+server';

// Pre-rename path for /api/templates/[id]. Kept for one major version.
export const PATCH: RequestHandler = deprecatedAlias(
	patchTemplate,
	'/api/policies',
	'/api/templates'
);
export const DELETE: RequestHandler = deprecatedAlias(
	deleteTemplate,
	'/api/policies',
	'/api/templates'
);
