import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad, PageServerLoadEvent } from './$types';
import { limitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import { appliedBudgets } from '#lib/features/projects/applied-budgets.server.ts';
import { parentLookup } from '#lib/features/projects/limit-parents.server.ts';
import { projectActions } from '#lib/features/projects/project-actions.server.ts';
import { tokenCreateOptions } from '#lib/features/tokens/create-options.server.ts';
import { tokenRows } from '#lib/features/tokens/token-rows.server.ts';
import type { UsageDimension } from '#lib/features/usage/group.ts';
import { requireAccess, type Access } from '#lib/server/access.ts';
import { projectEffectiveLimits } from '#lib/server/gateway-client.ts';
import { grantableRoles, listInvitations, listMembers } from '#lib/server/members.ts';
import { getProject, type ProjectView } from '#lib/server/projects.ts';
import { getSettings } from '#lib/server/settings.ts';
import { listTeams } from '#lib/server/teams.ts';
import { loadUsageAnalysis, streamed } from '#lib/server/usage-analysis.ts';

const DIMENSIONS: readonly UsageDimension[] = [
	'model',
	'token',
	'provider',
	'connection',
	'environment',
	'status',
	'tier',
	'meter',
	'line'
];

const scopeOf = (p: ProjectView) =>
	({ type: 'project', projectId: p.id, teamId: p.teamId }) as const;

async function overview(event: PageServerLoadEvent, access: Access, project: ProjectView) {
	if (!access.can('usage.read', scopeOf(project))) return null;
	const [analysis, settings] = await Promise.all([
		loadUsageAnalysis(event, access.visibility('usage.read'), {
			projectId: project.id,
			dimensions: DIMENSIONS,
			donutDims: ['model', 'token', 'provider']
		}),
		getSettings()
	]);
	return {
		analysis,
		budgetThreshold: settings.budgetAlertThresholdPct / 100,
		budgets: streamed(
			appliedBudgets(access, { teamId: project.teamId, projectId: project.id }),
			[],
			'budgets'
		)
	};
}

async function limits(access: Access, project: ProjectView) {
	const [lookup, editor, effective] = await Promise.all([
		parentLookup(access),
		limitsEditorData(access, { type: 'project', id: project.id }),
		projectEffectiveLimits(project.id)
	]);
	return {
		stored: project.limits,
		parents: lookup.ofProject(project),
		editor,
		effective,
		readonly: !access.can('limits.write', scopeOf(project))
	};
}

async function people(access: Access, project: ProjectView) {
	const [members, invitations, roles] = await Promise.all([
		listMembers(access),
		listInvitations(access),
		grantableRoles(access, scopeOf(project))
	]);
	return { members, invitations, roles };
}

/** Teams the project could move to: the change swaps limits, so both rights count on both sides. */
async function moveTargets(access: Access, project: ProjectView) {
	const may = (teamId: string) =>
		access.can('projects.write', { type: 'team', teamId }) &&
		access.can('limits.write', { type: 'team', teamId });
	if (!may(project.teamId)) return [];
	return (await listTeams(access))
		.filter((t) => t.id !== project.teamId && may(t.id))
		.map(({ id, name }) => ({ id, name }));
}

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	const project = await getProject(access, event.params.id);
	if (!project) error(404, m.projects_page_not_found());
	const scope = scopeOf(project);
	const tabs = [
		'overview' as const,
		...(access.can('tokens.read', scope) ? ['tokens' as const] : []),
		'limits' as const,
		...(access.can('members.write', scope) ? ['access' as const] : [])
	];
	const asked = event.url.searchParams.get('tab');
	const tab = tabs.find((t) => t === asked) ?? 'overview';
	const [create, targets] = await Promise.all([
		tokenCreateOptions(access),
		moveTargets(access, project)
	]);
	const { limits: stored, ...facts } = project;
	void stored;
	return {
		project: facts,
		tabs,
		tab,
		moveTargets: targets,
		...create,
		overview: tab === 'overview' ? await overview(event, access, project) : null,
		tokens: tab === 'tokens' ? await tokenRows(access, project.id) : null,
		limits: tab === 'limits' ? await limits(access, project) : null,
		people: tab === 'access' ? await people(access, project) : null
	};
};

export const actions: Actions = { limits: projectActions.limits };
