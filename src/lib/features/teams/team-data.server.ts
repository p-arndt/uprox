/** Reads the teams pages need on top of the teams themselves. */
import { onlyLimits } from '#lib/features/limits/limit-draft.ts';
import { m } from '#lib/paraglide/messages.js';
import type { ParentLimits } from '#lib/features/limits/limit-text.ts';
import { resolveUsageRange } from '#lib/features/usage/range.ts';
import type { Access } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import { listProjects } from '#lib/server/projects.ts';
import { getSettings } from '#lib/server/settings.ts';
import { listTeams } from '#lib/server/teams.ts';
import { orgUsageByDimension } from '#lib/server/usage-queries/by-dimension.ts';
import { isEmptyVisibility, type Visibility } from '#lib/server/visibility.ts';
import type { TeamRow } from './team-list';

const sees = (v: Visibility, teamId: string) => v.all || v.teamIds.includes(teamId);

/** Requests and spend of this month (UTC) by team or project id. */
async function monthlyUsage(
	visibility: Visibility,
	dimension: 'team' | 'project',
	teamId?: string
): Promise<Map<string, { requests: number; spend: number }>> {
	if (isEmptyVisibility(visibility)) return new Map();
	const rows = await orgUsageByDimension(visibility, resolveUsageRange('this-month'), dimension, {
		teamId
	});
	return new Map(rows.map((r) => [r.key, { requests: r.requests, spend: r.costUsd }]));
}

export async function teamRows(access: Access): Promise<TeamRow[]> {
	const visibility = access.visibility('usage.read');
	const [teams, projects, usage, byProject, budgets] = await Promise.all([
		listTeams(access),
		listProjects(access),
		monthlyUsage(visibility, 'team'),
		monthlyUsage(visibility, 'project'),
		budgetStatuses(access.visibility())
	]);
	return teams.map((t) => {
		const monthly = budgets.find((b) => b.scope === 'team' && b.id === t.id)?.monthly;
		// the figures of someone who sees single projects cover only those projects
		const readable = usage.has(t.id) || sees(visibility, t.id);
		return {
			id: t.id,
			name: t.name,
			projects: t.projectCount,
			split: projects
				.filter((p) => p.teamId === t.id)
				.map((p) => ({ name: p.name, spend: byProject.get(p.id)?.spend ?? 0 }))
				.sort((a, b) => b.spend - a.spend),
			requests: readable ? (usage.get(t.id)?.requests ?? 0) : null,
			spend: readable ? (usage.get(t.id)?.spend ?? 0) : null,
			budget: monthly ? { spent: monthly.spentUsd, limit: monthly.budgetUsd } : null
		};
	});
}

/** The organization above a team. Only whoever sees everything is told its limits. */
export async function organizationParent(access: Access): Promise<ParentLimits> {
	return {
		level: 'organization',
		name: m.people_organization_name(),
		limits: access.visibility().all ? onlyLimits(await getSettings()) : null
	};
}
