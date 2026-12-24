/** What the connect snippets offer a user: models, aliases and a model to start with. */
import type { Access } from '#lib/server/access.ts';
import { logError } from '#lib/server/log.ts';
import { listAliases } from '#lib/server/aliases.ts';
import { listConnections } from '#lib/server/connections.ts';
import { gatewayModels } from '#lib/server/gateway-client.ts';
import { getEffectivePriceMap } from '#lib/server/pricing.ts';
import { resolvePrice } from '#lib/server/providers.ts';
import { listRequestPage } from '#lib/server/request-queries.ts';
import { bareName, cheapest, textModels, type AliasOption } from './models';

export interface ConnectOptions {
	/** text models some connection serves; empty while the gateway is down */
	models: string[];
	aliases: AliasOption[];
	/** null when nothing is known to work */
	defaultModel: string | null;
	hasConnection: boolean;
}

/** Assumes a connection, so a failed lookup does not claim there is none. */
const UNKNOWN: ConnectOptions = {
	models: [],
	aliases: [],
	defaultModel: null,
	hasConnection: true
};

/** Enough recent rows to get past embeddings and other calls that are not text. */
const RECENT = 20;

async function lastWorkingModel(access: Access): Promise<string | null> {
	const visibility = access.visibility('requests.read');
	const { entries } = await listRequestPage(visibility, { status: 'ok' }, RECENT);
	const row = entries.find((e) => e.endpoint === 'generate' && (e.requestedModel ?? e.model));
	return row?.requestedModel ?? row?.model ?? null;
}

export async function connectOptions(access: Access): Promise<ConnectOptions> {
	const [aliases, connections, served, recent] = await Promise.all([
		listAliases(access),
		listConnections(access),
		gatewayModels(),
		lastWorkingModel(access)
	]);
	const byConnection = served.status === 'ok' ? served.data : {};
	const models = textModels(Object.values(byConnection).flat());

	const slugs = new Set(connections.map((c) => c.slug));
	const known = new Set([...models, ...aliases.map((a) => a.name)]);
	// a model that worked last month is no help once its connection is gone
	const usable =
		recent !== null &&
		(models.length === 0 || known.has(recent) || known.has(bareName(recent, slugs)));
	let defaultModel = (usable ? recent : null) ?? aliases[0]?.name ?? null;
	if (!defaultModel) {
		// connections arrive highest priority first
		const first = connections
			.map((c) => textModels(byConnection[c.id] ?? []))
			.find((names) => names.length > 0);
		if (first) {
			const prices = await getEffectivePriceMap();
			defaultModel = cheapest(first, (model) => {
				const price = resolvePrice(prices, model);
				return price ? price.in + price.out : null;
			});
		}
	}
	return {
		models,
		aliases: aliases.map(({ name, targets }) => ({ name, targets })),
		defaultModel,
		hasConnection: connections.length > 0
	};
}

/**
 * For returning un-awaited from a load, so a slow gateway does not hold up the page.
 * Never rejects: without options the snippets still work with a typed model name.
 */
export function streamedConnectOptions(access: Access): Promise<ConnectOptions> {
	return connectOptions(access).catch((err: unknown) => {
		logError('connect: loading the options failed', err);
		return UNKNOWN;
	});
}
