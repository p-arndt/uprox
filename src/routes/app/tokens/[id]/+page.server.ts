import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad, PageServerLoadEvent } from './$types';
import { streamedConnectOptions } from '#lib/features/connect/connect-options.server.ts';
import { limitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import { appliedBudgets } from '#lib/features/projects/applied-budgets.server.ts';
import { parentLookup } from '#lib/features/projects/limit-parents.server.ts';
import { tokenCreateOptions } from '#lib/features/tokens/create-options.server.ts';
import { tokenActions } from '#lib/features/tokens/token-actions.server.ts';
import { tokenRow } from '#lib/features/tokens/token-rows.server.ts';
import type { UsageDimension } from '#lib/features/usage/group.ts';
import { requireAccess, type Access } from '#lib/server/access.ts';
import { tokenEffectiveLimits } from '#lib/server/gateway-client.ts';
import { getProject } from '#lib/server/projects.ts';
import { listRequestPage } from '#lib/server/request-queries.ts';
import { getSettings } from '#lib/server/settings.ts';
import { getToken, type TokenView } from '#lib/server/tokens.ts';
import { loadUsageAnalysis, streamed } from '#lib/server/usage-analysis.ts';

const DIMENSIONS: readonly UsageDimension[] = [
	'model',
	'provider',
	'connection',
	'status',
	'tier',
	'meter',
	'line'
];
const LATEST = 10;

async function overview(event: PageServerLoadEvent, access: Access, token: TokenView) {
	const scope = { type: 'project', projectId: token.projectId, teamId: token.teamId } as const;
	const [usage, requests] = await Promise.all([
		access.can('usage.read', scope)
			? Promise.all([
					loadUsageAnalysis(event, access.visibility('usage.read'), {
						tokenId: token.id,
						dimensions: DIMENSIONS,
						donutDims: ['model', 'provider', 'connection']
					}),
					getSettings()
				]).then(([analysis, settings]) => ({
					analysis,
					budgetThreshold: settings.budgetAlertThresholdPct / 100,
					budgets: streamed(appliedBudgets(access, { ...token, tokenId: token.id }), [], 'budgets')
				}))
			: null,
		access.can('requests.read', scope)
			? listRequestPage(access.visibility('requests.read'), { tokenId: token.id }, LATEST)
			: null
	]);
	return { usage, requests: requests?.entries ?? null };
}

async function limits(access: Access, token: TokenView) {
	const project = await getProject(access, token.projectId);
	const scope = { type: 'project', projectId: token.projectId, teamId: token.teamId } as const;
	const [lookup, editor, effective] = await Promise.all([
		parentLookup(access),
		limitsEditorData(access, { type: 'token', id: token.id }),
		token.status === 'revoked' ? null : tokenEffectiveLimits(token.id)
	]);
	return {
		stored: token.limits,
		parents: project ? lookup.ofToken(project) : [],
		editor,
		effective,
		readonly: token.status === 'revoked' || !access.can('limits.write', scope) || !token.writable
	};
}

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	const token = await getToken(access, event.params.id);
	if (!token) error(404, m.tokens_page_not_found());
	const asked = event.url.searchParams.get('tab');
	const revoked = token.status === 'revoked';
	const tab =
		asked === 'limits' ? 'limits' : asked === 'connect' && !revoked ? 'connect' : 'overview';

	return {
		token: tokenRow(token),
		tab,
		...(await tokenCreateOptions(access)),
		overview: tab === 'overview' ? await overview(event, access, token) : null,
		limits: tab === 'limits' ? await limits(access, token) : null,
		connect: tab === 'connect' ? streamedConnectOptions(access) : null
	} as const;
};

export const actions: Actions = { limits: tokenActions.limits };
