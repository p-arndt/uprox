/**
 * What a user may see of the traffic. Every query over request data takes one as
 * its first argument, so a caller cannot forget to scope a read.
 */
import { inArray, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';

export type Visibility = { all: true } | { all: false; teamIds: string[]; projectIds: string[] };

/** True when nothing at all is visible. */
export function isEmptyVisibility(visibility: Visibility): boolean {
	return !visibility.all && visibility.teamIds.length === 0 && visibility.projectIds.length === 0;
}

/**
 * The visibility as a WHERE predicate over a row that carries a team and a
 * project. A visible team includes all its projects; a visible project does not
 * reveal the rest of its team. Nothing visible matches nothing, never
 * everything.
 */
export function visibilityPredicate(
	visibility: Visibility,
	columns: { teamId: AnyColumn; projectId: AnyColumn }
): SQL {
	if (visibility.all) return sql`true`;
	const { teamIds, projectIds } = visibility;
	return (
		or(
			teamIds.length > 0 ? inArray(columns.teamId, teamIds) : undefined,
			projectIds.length > 0 ? inArray(columns.projectId, projectIds) : undefined
		) ?? sql`false`
	);
}

/** A canonical identity of a visibility, for cache keys. */
export function visibilityKey(visibility: Visibility): string {
	if (visibility.all) return 'all';
	return JSON.stringify([[...visibility.teamIds].sort(), [...visibility.projectIds].sort()]);
}
