import { resolve } from '$app/paths';
import { budgetRules, type RequestRules } from '#lib/features/requests/rules.ts';
import { explain } from '#lib/features/requests/outcome.ts';
import type { RequestEntry } from '#lib/features/requests/types.ts';
import type { Scope } from '#lib/permissions.ts';
import type { Access } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import { listConnections } from '#lib/server/connections.ts';
import { tokenEffectiveLimits, type LimitSource } from '#lib/server/gateway-client.ts';
import { getToken } from '#lib/server/tokens.ts';

/** The rules that apply now to the token of a refused request; null when none explain it. */
export async function requestRules(
	access: Access,
	entry: RequestEntry
): Promise<RequestRules | null> {
	const kind = explain(entry)?.rules;
	if (!kind) return null;
	const [result, token] = await Promise.all([
		tokenEffectiveLimits(entry.tokenId),
		getToken(access, entry.tokenId)
	]);

	if (kind === 'budget') {
		if (result.status !== 'ok') return { kind, result };
		const statuses = await budgetStatuses(access.visibility('usage.read'));
		// the token may have moved since the request, so its current place counts
		const place = token ?? entry;
		const hrefOf = (source: LimitSource) => limitsHref(access, source, place);
		return { kind, result: { status: 'ok', data: budgetRules(result.data, statuses, hrefOf) } };
	}

	const connections = (await listConnections(access)).map(({ id, label }) => ({ id, label }));
	if (kind === 'rate') return { kind, result, connections };
	return { kind, result, connections, endpoints: token?.endpoints ?? null };
}

function limitsHref(
	access: Access,
	source: LimitSource,
	place: { teamId: string; projectId: string }
): string | null {
	const scopes: Record<LimitSource['scope'], Scope> = {
		organization: { type: 'organization' },
		team: { type: 'team', teamId: place.teamId },
		project: { type: 'project', ...place },
		token: { type: 'project', ...place }
	};
	if (!access.can('limits.write', scopes[source.scope])) return null;
	switch (source.scope) {
		case 'organization':
			return resolve('/app/settings');
		case 'team':
			return `${resolve('/app/teams/[id]', { id: source.id })}?tab=limits`;
		case 'project':
			return `${resolve('/app/projects/[id]', { id: source.id })}?tab=limits`;
		case 'token':
			return `${resolve('/app/tokens/[id]', { id: source.id })}?tab=limits`;
	}
}
