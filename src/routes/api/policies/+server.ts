import type { RequestHandler } from './$types';
import { deprecatedAlias } from '#lib/server/api/deprecated-alias.ts';
import { GET as listTemplates, POST as createTemplate } from '../templates/+server';

// Pre-rename path for /api/templates. Kept for one major version.
export const GET: RequestHandler = deprecatedAlias(
	listTemplates,
	'/api/policies',
	'/api/templates'
);
export const POST: RequestHandler = deprecatedAlias(
	createTemplate,
	'/api/policies',
	'/api/templates'
);
