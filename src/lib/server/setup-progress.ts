/** How far an org has got through setting up the gateway, for onboarding hints. */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { machineToken, project, providerSecret } from '#lib/server/db/schema.ts';
import { inVisibleProjects } from '#lib/server/visibility.ts';
import { notInternalToken } from '#lib/server/tokens.ts';
import type { Visibility } from '#lib/server/usage-queries/predicates.ts';

export interface SetupProgress {
	providerKeys: number;
	activeTokens: number;
}

/**
 * Counts of the two prerequisites for a first proxied request. Tokens are counted
 * for the visible teams only, so a member's checklist never reveals other teams.
 */
export async function setupProgress(visible: Visibility | null): Promise<SetupProgress> {
	const [[keys], [tokens]] = await Promise.all([
		db.select({ count: sql<number>`count(*)::int` }).from(providerSecret),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(machineToken)
			.innerJoin(project, eq(project.id, machineToken.projectId))
			.where(
				and(isNull(machineToken.revokedAt), notInternalToken(), inVisibleProjects(project, visible))
			)
	]);
	return { providerKeys: Number(keys?.count ?? 0), activeTokens: Number(tokens?.count ?? 0) };
}

/**
 * `/app?setup` keeps the setup checklist reachable after traffic exists, so the
 * cost analysis can link to it on an empty window without bouncing straight back.
 */
export const SETUP_CHECKLIST_PARAM = 'setup';

/**
 * Where `/app` should send the operator instead of the checklist: always the
 * cost analysis, the start page even on a fresh instance (its empty state links
 * back here), unless the checklist was asked for explicitly. Null keeps them on
 * the checklist.
 */
export function setupChecklistRedirect(url: URL): '/app/usage' | null {
	return url.searchParams.has(SETUP_CHECKLIST_PARAM) ? null : '/app/usage';
}
