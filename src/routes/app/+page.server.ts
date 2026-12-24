import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { loadFirstRun } from '#lib/features/overview/first-run.server.ts';
import { loadOverview } from '#lib/features/overview/overview.server.ts';
import { overviewRange } from '#lib/features/overview/usage-cells.ts';
import { requireAccess } from '#lib/server/access.ts';
import { hierarchy } from '#lib/server/teams.ts';
import { lastRequestAt } from '#lib/server/usage-queries/last-request.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('usage.read')) error(403, 'usage.read is required');
	const mayWriteTokens =
		access.canAnywhere('tokens.write.own') || access.canAnywhere('tokens.write.any');
	const waiting =
		!event.url.searchParams.has('overview') &&
		(await lastRequestAt(access.visibility('requests.read'))) === null;
	if (!waiting) {
		return {
			stage: 'overview' as const,
			mayWriteTokens,
			overview: await loadOverview(
				access,
				await hierarchy(),
				overviewRange(event.url.searchParams.get('range'))
			)
		};
	}
	if (!mayWriteTokens && !access.can('connections.write')) return { stage: 'empty' as const };
	return { stage: 'setup' as const, setup: await loadFirstRun(access) };
};
