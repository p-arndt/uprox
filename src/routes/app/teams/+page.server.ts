import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrg, requirePermission } from '#lib/server/org.ts';
import { isOrgAdmin, visibilityOf } from '#lib/permissions.ts';
import { createTeam, listDepartments, listTeams, teamMonthSpend } from '#lib/server/teams.ts';
import { orgBudgetStatus } from '#lib/server/budget-status.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const visible = visibilityOf(actor);
	const canCreate = isOrgAdmin(actor.role);
	const [teams, spend, budgets, departments] = await Promise.all([
		listTeams(visible),
		teamMonthSpend(visible),
		orgBudgetStatus(visible),
		// suggestions for the create form, which only Org admins see
		canCreate ? listDepartments() : Promise.resolve([])
	]);
	// a team's budget is the pool that gateway spend in the team counts against
	const teamBudgets = new Map(
		budgets.filter((b) => b.kind === 'team').map((b) => [b.projectId, b])
	);
	return {
		teams: teams.map((t) => {
			const status = teamBudgets.get(t.id);
			// the monthly ceiling is the one people plan against; the daily one is the fallback
			const window = status?.monthly ?? status?.daily ?? null;
			return {
				id: t.id,
				name: t.name,
				department: t.department,
				memberCount: t.memberCount,
				projectCount: t.projectCount,
				spendUsd: spend.get(t.id) ?? 0,
				budget: window ? { budgetUsd: window.budgetUsd, spentUsd: window.spentUsd } : null,
				budgetWindow: status?.monthly ? ('monthly' as const) : ('daily' as const)
			};
		}),
		departments,
		canCreate
	};
};

export const actions: Actions = {
	create: async (event) => {
		await requirePermission(event, 'teams:admin');
		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'create', message: 'Name is required' });
		const row = await createTeam({ name, department: data.get('department')?.toString() });
		// the new team is empty: its page is where the first members and limits go
		redirect(303, `/app/teams/${row.id}`);
	}
};
