/**
 * Shared fixture helpers for the db tests. Tokens must sit in an environment, so
 * fixtures point them at the project's production environment.
 */
import { eq, sql } from 'drizzle-orm';

/** The project's default environment, as a scalar subquery for an insert's values. */
export const defaultEnvironment = (projectId: string) =>
	sql`(select "id" from "environment" where "project_id" = ${projectId} and "is_default")`;

/**
 * The Default team the migration creates on every database (see 0023_teams). Test
 * projects belong to it unless a test is about teams.
 */
export async function defaultTeamId(): Promise<string> {
	const { db } = await import('#lib/server/db/index.ts');
	const { team } = await import('#lib/server/db/schema.ts');
	const [row] = await db.select({ id: team.id }).from(team).where(eq(team.slug, 'default'));
	if (!row) throw new Error('Default team missing');
	return row.id;
}

/** An Org admin, who sees and may do everything. For calls that take an actor. */
export const ORG_ADMIN = { userId: '00000000-0000-0000-0000-00000000000a', role: 'owner', teams: [] };
