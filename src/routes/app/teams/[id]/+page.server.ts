import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrg, requirePermission } from '#lib/server/org.ts';
import { requireTeamAccess } from '#lib/server/access.ts';
import { isUuid } from '#lib/server/api/fields.ts';
import { can, isOrgAdmin, visibilityOf, type TeamRole } from '#lib/permissions.ts';
import {
	deleteTeam,
	getTeam,
	listDepartments,
	listTeamMembers,
	removeTeamMember,
	setTeamMember,
	updateTeam,
	userExists
} from '#lib/server/teams.ts';
import { listMembers } from '#lib/server/members.ts';
import { countActiveTokensByProject, listProjects } from '#lib/server/projects.ts';
import { orgUsageByProject } from '#lib/server/usage-queries/breakdowns.ts';
import { orgBudgetStatus } from '#lib/server/budget-status.ts';
import { getSettings } from '#lib/server/settings.ts';
import { knownModelIds, listTemplates } from '#lib/server/templates.ts';
import { PROVIDERS } from '#lib/server/providers.ts';
import { inlineFromForm } from '#lib/server/parse-config.ts';
import { isOn } from '#lib/server/form.ts';
import { modelPatternsError } from '#lib/model-patterns.ts';
import { monthPeriod } from '#lib/features/overview/period.ts';
import { inheritedForTeamForm } from '#lib/features/templates/effective-config.ts';
import { spendByProjectId } from '../../projects/project-display';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const visible = visibilityOf(actor);
	const team = await getTeam(event.params.id, visible);
	if (!team) error(404, 'Team not found');

	const canManage = can(actor, 'team:manage', { teamId: team.id });
	// the department is an org-wide reporting label, set by Org admins only
	const canSetDepartment = isOrgAdmin(actor.role);
	const monthStart = monthPeriod(new Date()).monthStart;
	// a team page shows the team's own rows only, never anyone's sandbox
	const teamOnly = { teamIds: [team.id], userId: null };
	const [
		members,
		projects,
		tokens,
		usage,
		budgets,
		settings,
		modelSuggestions,
		templates,
		users,
		departments
	] = await Promise.all([
		listTeamMembers(team.id),
		listProjects(teamOnly),
		countActiveTokensByProject(teamOnly),
		orgUsageByProject({ key: 'this-month', start: monthStart }, teamOnly),
		orgBudgetStatus(teamOnly),
		getSettings(),
		knownModelIds(),
		listTemplates(),
		// the picker only matters to people who can change the team
		canManage ? listMembers() : Promise.resolve([]),
		canSetDepartment ? listDepartments() : Promise.resolve([])
	]);

	const spend = spendByProjectId(usage);
	const memberIds = new Set(members.map((m) => m.userId));
	const teamBudget = budgets.find((b) => b.kind === 'team');
	const budgetWindow = teamBudget?.monthly ?? teamBudget?.daily ?? null;

	return {
		crumb: team.name,
		team,
		members: members.map((m) => ({ ...m, role: m.role as TeamRole })),
		candidates: users
			.filter((u) => !memberIds.has(u.id))
			.map((u) => ({ id: u.id, name: u.name, email: u.email })),
		projects: projects.map((p) => ({
			id: p.id,
			name: p.name,
			type: p.type,
			activeTokenCount: tokens[p.id] ?? 0,
			spendUsd: spend[p.id] ?? 0
		})),
		budget: budgetWindow
			? {
					budgetUsd: budgetWindow.budgetUsd,
					spentUsd: budgetWindow.spentUsd,
					window: teamBudget?.monthly ? ('monthly' as const) : ('daily' as const)
				}
			: null,
		canManage,
		canDelete: isOrgAdmin(actor.role),
		canSetDepartment,
		departments,
		providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label })),
		templates,
		modelSuggestions,
		inherited: inheritedForTeamForm({
			defaults: {
				cacheTtlSeconds: settings.cacheTtlSeconds,
				dailyBudgetUsd: settings.dailyBudgetUsd ?? 0,
				monthlyBudgetUsd: settings.monthlyBudgetUsd ?? 0
			}
		})
	};
};

export const actions: Actions = {
	rename: async (event) => {
		const { actor, team } = await requireTeamAccess(event, event.params.id, 'team:manage');
		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'rename', message: 'Name is required' });
		const department = data.get('department');
		// team admins see the field read-only; only an Org admin's post changes it
		await updateTeam(team.id, {
			name,
			...(department !== null && isOrgAdmin(actor.role)
				? { department: department.toString() }
				: {})
		});
		return { action: 'rename', success: true };
	},
	updateLimits: async (event) => {
		const { team } = await requireTeamAccess(event, event.params.id, 'team:manage');
		const data = await event.request.formData();
		const inline = inlineFromForm(data, { includeModels: true });
		const modelsError = modelPatternsError(inline.allowedModels ?? []);
		if (modelsError) return fail(400, { action: 'updateLimits', message: modelsError });
		await updateTeam(team.id, {
			...inline,
			membersCanCreateTokens: isOn(data.get('membersCanCreateTokens')),
			membersCanManageProjects: isOn(data.get('membersCanManageProjects'))
		});
		return { action: 'updateLimits', success: true };
	},
	addMember: async (event) => {
		const { team } = await requireTeamAccess(event, event.params.id, 'team:manage');
		const data = await event.request.formData();
		const userId = data.get('userId')?.toString() ?? '';
		const role = data.get('role') === 'admin' ? 'admin' : 'member';
		if (!isUuid(userId) || !(await userExists(userId))) {
			return fail(400, { action: 'addMember', message: 'Choose a person to add' });
		}
		await setTeamMember(team.id, userId, role);
		return { action: 'addMember', success: true };
	},
	setRole: async (event) => {
		const { team } = await requireTeamAccess(event, event.params.id, 'team:manage');
		const data = await event.request.formData();
		const userId = data.get('userId')?.toString() ?? '';
		const role = data.get('role') === 'admin' ? 'admin' : 'member';
		// changing a role never adds anyone: only current members have one to change
		const members = await listTeamMembers(team.id);
		if (!members.some((m) => m.userId === userId)) {
			return fail(404, { action: 'setRole', message: 'Member not found' });
		}
		await setTeamMember(team.id, userId, role);
		return { action: 'setRole', success: true };
	},
	removeMember: async (event) => {
		const { team } = await requireTeamAccess(event, event.params.id, 'team:manage');
		const data = await event.request.formData();
		const userId = data.get('userId')?.toString() ?? '';
		if (!isUuid(userId) || !(await removeTeamMember(team.id, userId))) {
			return fail(404, { action: 'removeMember', message: 'Member not found' });
		}
		return { action: 'removeMember', success: true };
	},
	delete: async (event) => {
		await requirePermission(event, 'teams:admin');
		const team = await getTeam(event.params.id, null);
		if (!team) error(404, 'Team not found');
		const result = await deleteTeam(team.id);
		if (!result.ok) {
			return fail(409, {
				action: 'delete',
				message: 'Move or delete the team’s projects before deleting the team'
			});
		}
		// the list reads this once to confirm the deletion, then drops it from the URL
		redirect(303, `/app/teams?deleted=${encodeURIComponent(team.name)}`);
	}
};
