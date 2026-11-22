import type { PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { attentionFromEvents } from '#lib/server/notifications/inbox.ts';
import { mergeAttention } from '#lib/features/notifications/attention-merge.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { orgStats } from '#lib/server/usage-queries/overview.ts';
import { loadOverview } from '#lib/server/overview.ts';
import { SETUP_CHECKLIST_PARAM } from '#lib/server/setup-progress.ts';
import { getSettings } from '#lib/server/settings.ts';
import { findSandbox } from '#lib/server/sandbox.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const visible = visibilityOf(actor);
	const { scope } = await event.parent();
	const [stats, overview, settings, events, sandbox] = await Promise.all([
		orgStats(visible, scope),
		loadOverview(visible, new Date(), scope),
		getSettings(),
		attentionFromEvents(actor.userId),
		findSandbox(actor.userId)
	]);
	return {
		stats,
		overview: { ...overview, attention: mergeAttention(overview.attention, events) },
		// the sandbox lifetime when members may test in their sandbox; undefined when off
		sandboxDays: settings.sandboxEnabled ? settings.sandboxTokenTtlDays : undefined,
		// the cost analysis links here on an empty window, so the checklist must stay reachable with traffic
		setupRequested: event.url.searchParams.has(SETUP_CHECKLIST_PARAM),
		// members' first step is their sandbox, which exists once it has been opened
		hasSandbox: sandbox !== null
	};
};
