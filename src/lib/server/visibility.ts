import { and, eq, inArray, isNull, or, sql, type Column, type SQL } from 'drizzle-orm';
import type { Visibility } from '#lib/permissions.ts';
import { auditLog, project } from '#lib/server/db/schema.ts';

/*
 * The one place that turns a caller's Visibility into SQL. Teams are read through
 * their own column; projects also read the caller's own sandbox (a project with
 * no team, owned by the caller); audit and usage rows reach a sandbox through
 * their project because they carry no team.
 */

/** A team column restricted to the caller's teams. Undefined means no restriction. */
export function inVisibleTeams(column: Column, visible: Visibility | null): SQL | undefined {
	if (visible === null) return undefined;
	return teamsIn(column, visible.teamIds);
}

/** A project row the caller may read: a visible team's project, or their own sandbox. */
export function inVisibleProjects(
	table: typeof project,
	visible: Visibility | null
): SQL | undefined {
	if (visible === null) return undefined;
	const teams = teamsIn(table.teamId, visible.teamIds);
	if (visible.userId === null) return teams;
	return or(teams, and(isNull(table.teamId), eq(table.ownerUserId, visible.userId)));
}

/**
 * An audit or usage row the caller may read. Rows of a team are visible through
 * team_id; rows of a sandbox carry no team and are matched through their project.
 */
export function inVisibleAudit(visible: Visibility | null): SQL | undefined {
	if (visible === null) return undefined;
	const teams = teamsIn(auditLog.teamId, visible.teamIds);
	if (visible.userId === null) return teams;
	const ownSandbox = sql`${auditLog.projectId} in (select ${project.id} from ${project} where ${project.ownerUserId} = ${visible.userId})`;
	return or(teams, and(isNull(auditLog.teamId), ownSandbox));
}

/** Whether one project (already loaded) is visible to the caller. */
export function canSeeProject(
	visible: Visibility | null,
	row: { teamId: string | null; ownerUserId: string | null }
): boolean {
	if (visible === null) return true;
	if (row.teamId !== null) return visible.teamIds.includes(row.teamId);
	return visible.userId !== null && row.ownerUserId === visible.userId;
}

function teamsIn(column: Column, teamIds: string[]): SQL {
	if (teamIds.length === 0) return sql`false`;
	return inArray(column, teamIds);
}
