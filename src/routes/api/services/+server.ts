import type { RequestHandler } from './$types';
import { deprecatedAlias } from '#lib/server/api/deprecated-alias.ts';
import { GET as listProjects, POST as createProject } from '../projects/+server';

// Pre-rename path for /api/projects. Kept for one major version.
export const GET: RequestHandler = deprecatedAlias(listProjects, '/api/services', '/api/projects');
export const POST: RequestHandler = deprecatedAlias(
	createProject,
	'/api/services',
	'/api/projects'
);
