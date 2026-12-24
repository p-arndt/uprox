/** What the setup steps need, for an installation without a visible request. */
import type { ProviderInfo } from '#lib/features/connections/connections.ts';
import { tokenCreateOptions } from '#lib/features/tokens/create-options.server.ts';
import type { Access } from '#lib/server/access.ts';
import { listConnections } from '#lib/server/connections.ts';
import { gatewayModels } from '#lib/server/gateway-client.ts';
import { PROVIDERS, type ProviderDef } from '#lib/server/providers.ts';
import { listTokens } from '#lib/server/tokens.ts';

/** Null while the gateway is away or has not asked the providers yet. */
async function modelCount(): Promise<number | null> {
	const result = await gatewayModels();
	if (result.status !== 'ok') return null;
	return new Set(Object.values(result.data).flat()).size || null;
}

const providerInfo = (): ProviderInfo[] =>
	Object.values(PROVIDERS).map((p: ProviderDef) => ({
		id: p.id,
		label: p.label,
		requiresEndpoint: p.requiresEndpoint,
		optionalAuth: p.optionalAuth,
		allowsHttp: p.allowsHttp,
		configurableResponses: p.configurableResponses
	}));

export async function loadFirstRun(access: Access) {
	const [connections, tokens] = await Promise.all([listConnections(access), listTokens(access)]);
	const { projects, defaults } = await tokenCreateOptions(access, tokens);
	const newest = tokens.find((t) => t.status === 'active' && t.writable);
	return {
		/** null for readers who may not connect one */
		providers: access.can('connections.write') ? providerInfo() : null,
		connections: connections.map(({ provider, label, slug }) => ({ provider, label, slug })),
		models: modelCount(),
		projects: projects.map(({ id, name, teamName }) => ({ id, name, teamName })),
		token: newest ? { id: newest.id, name: newest.name, recopyable: newest.recopyable } : null,
		recopyable: defaults.recopyable,
		connect: defaults.connect
	};
}

export type FirstRunData = Awaited<ReturnType<typeof loadFirstRun>>;
