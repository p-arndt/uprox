/** Display helpers for the teams list and team detail pages. */
import type { TeamRole } from '#lib/permissions.ts';

/** The mono summary line under the list title, e.g. "2 teams · 5 members". */
export function teamsSummary(teamCount: number, memberCount: number): string {
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	return `${plural(teamCount, 'team', 'teams')} · ${plural(memberCount, 'member', 'members')}`;
}

/** The label of a team role, as the members table shows it. */
export function teamRoleLabel(role: TeamRole): string {
	return role === 'admin' ? 'Team admin' : 'Member';
}

/** How far a ceiling is used, as a whole percentage (capped at 100 for the bar). */
export function budgetPercent(spentUsd: number, budgetUsd: number): number {
	if (budgetUsd <= 0) return 0;
	return Math.min(100, Math.round((spentUsd / budgetUsd) * 100));
}

/** The member count line for a team, e.g. "1 member". */
export function memberCountLabel(count: number): string {
	return `${count} ${count === 1 ? 'member' : 'members'}`;
}
