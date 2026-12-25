import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages.js';
import { limitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import { projectRows } from '#lib/features/projects/project-rows.server.ts';
import { teamChoices } from '#lib/features/projects/team-choices.server.ts';
import { organizationParent } from '#lib/features/teams/team-data.server.ts';
import { openTab, type TeamTab } from '#lib/features/teams/team-tabs.ts';
import { USAGE_DIMENSIONS } from '#lib/features/usage/group.ts';
import type { Scope } from '#lib/permissions.ts';
import { requireAccess, requireActor, type Access } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import { actionFailure } from '#lib/server/input.ts';
import { parseLimits } from '#lib/server/limits.ts';
import { listProjects } from '#lib/server/projects.ts';
import { grantableRoles, listInvitations, listMembers } from '#lib/server/members.ts';
import { getSettings } from '#lib/server/settings.ts';
import { deleteTeam, hierarchy, listTeams, updateTeam } from '#lib/server/teams.ts';
import { loadUsageAnalysis, streamed } from '#lib/server/usage-analysis.ts';

async function projectsView(access: Access, teamId: string, mayCreate: boolean) {
	const [projects, choices] = await Promise.all([
		projectRows(access, { teamId }),
		mayCreate ? teamChoices(access) : null
	]);
	return {
		projects,
		create: choices && {
			teams: choices.teams.filter((t) => t.id === teamId),
			limitsData: choices.limitsData
		}
	};
}

async function limitsView(access: Access, teamId: string) {
	const [editor, parent] = await Promise.all([
		limitsEditorData(access, { type: 'team', id: teamId }),
		organizationParent(access)
	]);
	return { editor, parent };
}

async function accessView(access: Access, scope: Scope) {
	const [members, invitations, roles] = await Promise.all([
		listMembers(access),
		listInvitations(access),
		grantableRoles(access, scope)
	]);
	return { members, invitations, roles };
}

async function usageView(
	event: Parameters<PageServerLoad>[0],
	access: Access,
	teamId: string,
	projectCount: number
) {
	const visibility = access.visibility('usage.read');
	const [analysis, settings] = await Promise.all([
		loadUsageAnalysis(event, visibility, {
			teamId,
			// a dimension with one value explains nothing
			dimensions: USAGE_DIMENSIONS.map((d) => d.key).filter(
				(d) => d !== 'team' && (d !== 'project' || projectCount > 1)
			)
		}),
		getSettings()
	]);
	return {
		analysis,
		budgets: streamed(
			budgetStatuses(visibility, { only: { scope: 'team', id: teamId } }),
			[],
			'budgets'
		),
		budgetThreshold: settings.budgetAlertThresholdPct / 100
	};
}

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	const [teams, { showTeams }] = await Promise.all([listTeams(access), hierarchy()]);
	const team = teams.find((t) => t.id === event.params.id);
	if (!team) error(404, m.people_error_team_not_found());

	const scope: Scope = { type: 'team', teamId: team.id };
	// without the whole team in view there are only the reader's own projects to show
	const whole = team.limits !== null;
	const tabs: TeamTab[] = ['projects'];
	if (whole && access.can('usage.read', scope)) tabs.push('usage');
	if (whole) tabs.push('limits');
	if (access.can('members.write', scope)) tabs.push('access');
	const tab = openTab(event.url.searchParams, tabs);
	const others = teams.filter((t) => t.id !== team.id);

	const [projectNames, projects, usage, limits, people] = await Promise.all([
		listProjects(access, { teamId: team.id }).then((all) => all.map((p) => p.name)),
		tab === 'projects' ? projectsView(access, team.id, access.can('projects.write', scope)) : null,
		tab === 'usage' ? usageView(event, access, team.id, team.projectCount) : null,
		tab === 'limits' ? limitsView(access, team.id) : null,
		tab === 'access' ? accessView(access, scope) : null
	]);
	return {
		projectNames,
		team,
		whole,
		tabs,
		tab,
		mayDelete: showTeams && access.can('teams.write'),
		remaining: access.can('teams.write') && others.length === 1 ? others[0]!.name : null,
		projects,
		usage,
		limits,
		people
	};
};

export const actions: Actions = {
	rename: async (event) => {
		const actor = requireActor(event);
		const name = (await event.request.formData()).get('name')?.toString() ?? '';
		try {
			await updateTeam(actor, event.params.id, { name });
		} catch (err) {
			return actionFailure(err);
		}
		return {};
	},

	limits: async (event) => {
		const actor = requireActor(event);
		try {
			await updateTeam(actor, event.params.id, {
				limits: parseLimits(await event.request.formData())
			});
		} catch (err) {
			return actionFailure(err);
		}
		return {};
	},

	delete: async (event) => {
		const actor = requireActor(event);
		try {
			await deleteTeam(actor, event.params.id);
		} catch (err) {
			return actionFailure(err);
		}
		redirect(303, '/app/teams');
	}
};
