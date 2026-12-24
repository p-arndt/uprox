/** Projects with this month's traffic and budget, for the project table. */
import { resolveUsageRange } from '#lib/features/usage/range.ts';
import type { Access } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import { listProjects } from '#lib/server/projects.ts';
import { orgUsageByDimension } from '#lib/server/usage-queries/by-dimension.ts';
import type { ProjectRow } from './projects';

export async function projectRows(
	access: Access,
	filter: { teamId?: string } = {}
): Promise<ProjectRow[]> {
	const visibility = access.visibility('usage.read');
	const [projects, usage, budgets] = await Promise.all([
		listProjects(access, filter),
		orgUsageByDimension(visibility, resolveUsageRange('this-month'), 'project', filter),
		budgetStatuses(visibility)
	]);
	const used = new Map(usage.map((u) => [u.key, u]));
	const monthly = new Map(
		budgets.flatMap((b) => (b.scope === 'project' && b.monthly ? [[b.id, b.monthly] as const] : []))
	);
	return projects.map((p) => {
		const readable = access.can('usage.read', {
			type: 'project',
			projectId: p.id,
			teamId: p.teamId
		});
		const row = used.get(p.id);
		const budget = monthly.get(p.id);
		return {
			id: p.id,
			name: p.name,
			description: p.description,
			teamId: p.teamId,
			teamName: p.teamName,
			activeTokens: p.activeTokens,
			requests: readable ? (row?.requests ?? 0) : null,
			spendUsd: readable ? (row?.costUsd ?? 0) : null,
			budget: budget ? { usedUsd: budget.spentUsd, limitUsd: budget.budgetUsd } : null
		};
	});
}
