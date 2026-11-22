import { modelPatternsError } from '#lib/model-patterns.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrg, requirePermission } from '#lib/server/org.ts';
import { can, visibilityOf } from '#lib/permissions.ts';
import { requireProjectAccess } from '#lib/server/access.ts';
import { defaultTeamFor } from '#lib/server/teams.ts';
import {
	listProjects,
	createProject,
	updateProject,
	deleteProject,
	countActiveTokensByProject,
	projectNameTaken,
	PROJECT_NAME_TAKEN
} from '#lib/server/projects.ts';
import { orgUsageByProject } from '#lib/server/usage-queries/breakdowns.ts';
import { monthPeriod } from '#lib/features/overview/period.ts';
import { projectFormOptions, projectFromForm } from './project-form.server';
import { spendByProjectId } from './project-display';
import { SANDBOX_TYPE } from '#lib/server/sandbox.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const visible = visibilityOf(actor);
	const monthStart = monthPeriod(new Date()).monthStart;
	const [rows, activeTokens, options, usage] = await Promise.all([
		listProjects(visible),
		countActiveTokensByProject(visible),
		projectFormOptions(visible),
		orgUsageByProject({ key: 'this-month', start: monthStart }, visible)
	]);
	return {
		projects: rows.map((s) => ({ ...s, activeTokenCount: activeTokens[s.id] ?? 0 })),
		spend: spendByProjectId(usage),
		templates: options.templates,
		teams: options.teams,
		// the teams the caller may create projects in: the form only offers these
		manageableTeamIds: options.teams
			.filter((t) => can(actor, 'projects:manage', { teamId: t.id }))
			.map((t) => t.id),
		providers: options.providers,
		defaults: options.defaults,
		modelSuggestions: options.modelSuggestions
	};
};

export const actions: Actions = {
	create: async (event) => {
		const actor = await requireOrg(event);
		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'create', message: 'Name is required' });
		if (await projectNameTaken(name))
			return fail(409, { action: 'create', message: PROJECT_NAME_TAKEN });
		const fields = projectFromForm(data);
		const teamId = fields.teamId ?? (await defaultTeamFor(actor, 'projects:manage'));
		if (!teamId) return fail(400, { action: 'create', message: 'Choose a team' });
		await requirePermission(event, 'projects:manage', { teamId });
		const modelsError = modelPatternsError(fields.allowedModels ?? []);
		if (modelsError) return fail(400, { action: 'create', message: modelsError });
		await createProject({ ...fields, teamId, name, description: fields.description ?? undefined });
		return { action: 'create', success: true };
	},
	update: async (event) => {
		const data = await event.request.formData();
		const id = data.get('id')?.toString();
		if (!id) return fail(400, { action: 'update', message: 'Missing project id' });
		const { project } = await requireProjectAccess(event, id, 'projects:manage');
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'update', message: 'Name is required' });
		if (await projectNameTaken(name, id))
			return fail(409, { action: 'update', message: PROJECT_NAME_TAKEN });
		// a sandbox keeps its type and (absent) team; the form only edits its limits
		const posted = projectFromForm(data);
		const fields =
			project.type === SANDBOX_TYPE ? { ...posted, type: undefined, teamId: undefined } : posted;
		if (fields.teamId && fields.teamId !== project.teamId) {
			await requirePermission(event, 'projects:manage', { teamId: fields.teamId });
		}
		const modelsError = modelPatternsError(fields.allowedModels ?? []);
		if (modelsError) return fail(400, { action: 'update', message: modelsError });
		await updateProject(id, { ...fields, name });
		return { action: 'update', success: true };
	},
	delete: async (event) => {
		const data = await event.request.formData();
		const id = data.get('id')?.toString();
		if (!id) return fail(400, { action: 'delete', message: 'Missing project id' });
		await requireProjectAccess(event, id, 'projects:manage');
		await deleteProject(id);
		return { action: 'delete', success: true };
	}
};
