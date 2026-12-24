/** The budgets that stand over one project or token, from the organization down. */
import type { BudgetStatus } from '#lib/features/budget/budget.ts';
import type { Access } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';

export async function appliedBudgets(
	access: Access,
	on: { teamId: string; projectId: string; tokenId?: string }
): Promise<BudgetStatus[]> {
	const visibility = access.visibility('usage.read');
	const levels = await Promise.all([
		budgetStatuses(visibility, { only: { scope: 'organization', id: 'organization' } }),
		budgetStatuses(visibility, { only: { scope: 'team', id: on.teamId } }),
		budgetStatuses(visibility, { only: { scope: 'project', id: on.projectId } }),
		on.tokenId ? budgetStatuses(visibility, { only: { scope: 'token', id: on.tokenId } }) : []
	]);
	return levels.flat();
}
