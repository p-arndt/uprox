/**
 * Turns the limits of uprox 0.32 into the v1 cascade. There a preset (policy) could
 * sit behind a service and behind a token, the most specific number won, an empty
 * list allowed everything and 0 meant unlimited. Here every level narrows the one
 * above, an empty list allows nothing and NULL sets no limit.
 */

/** The limit columns that service, machine_token and policy shared. */
export interface LegacyLayer {
	allowed_providers: string[] | null;
	allowed_models: string[] | null;
	preferred_provider: string | null;
	rate_limit_per_minute: number | null;
	daily_budget_usd: string | null;
	monthly_budget_usd: string | null;
	cache_ttl_seconds: number | null;
}

export interface LegacyConnection {
	id: string;
	provider: string;
}

/** The first set value, most specific layer first. */
export function firstSet<T>(
	layers: readonly LegacyLayer[],
	pick: (layer: LegacyLayer) => T | null
): T | null {
	for (const layer of layers) {
		const value = pick(layer);
		if (value !== null) return value;
	}
	return null;
}

const zeroIsUnlimited = <T extends string | number>(value: T | null): T | null =>
	value === null || Number(value) === 0 ? null : value;

/** The names both patterns match, as one pattern; null when there are none. */
function narrower(a: string, b: string): string | null {
	const covers = (outer: string, inner: string) =>
		outer.endsWith('*') ? inner.startsWith(outer.slice(0, -1)) : outer === inner;
	if (covers(a, b)) return b;
	return covers(b, a) ? a : null;
}

/** One list that allows what all non-empty lists allow; null without any. */
function intersectModels(lists: readonly (string[] | null)[]): string[] | null {
	return lists
		.filter((list) => list !== null && list.length > 0)
		.map((list) => list!.map((pattern) => pattern.toLowerCase()))
		.reduce<string[] | null>((all, list) => {
			if (!all) return [...new Set(list)];
			const both = all.flatMap((a) => list.map((b) => narrower(a, b)));
			return [...new Set(both.filter((pattern) => pattern !== null))];
		}, null);
}

/**
 * The connections the layers leave, or null when they leave all. A pinned connection
 * replaced the others of its own provider and did not touch the rest.
 */
function allowedConnections(
	layers: readonly LegacyLayer[],
	connections: readonly LegacyConnection[],
	pinnedId: string | null
): string[] | null {
	const lists = layers.map((l) => l.allowed_providers).filter((l) => l !== null && l.length > 0);
	const pinned = connections.find((c) => c.id === pinnedId);
	const left = connections.filter(
		(c) =>
			lists.every((list) => list!.includes(c.provider)) &&
			(!pinned || c.provider !== pinned.provider || c.id === pinned.id)
	);
	if (lists.length === 0 && left.length === connections.length) return null;
	return left.map((c) => c.id);
}

/** Everything but the rate, which needs a look at project and tokens together. */
export function convertLimits(
	layers: readonly LegacyLayer[],
	connections: readonly LegacyConnection[],
	pinnedId: string | null = null
) {
	return {
		allowedConnections: allowedConnections(layers, connections, pinnedId),
		allowedModels: intersectModels(layers.map((l) => l.allowed_models)),
		dailyBudgetUsd: zeroIsUnlimited(firstSet(layers, (l) => l.daily_budget_usd)),
		monthlyBudgetUsd: zeroIsUnlimited(firstSet(layers, (l) => l.monthly_budget_usd)),
		cacheTtlSeconds: firstSet(layers, (l) => l.cache_ttl_seconds)
	};
}

/**
 * The rate of a project and of its tokens. A token could go above its service, which
 * v1 cannot express: then the project sets nothing and every token carries its own rate.
 */
export function convertRates(
	service: readonly LegacyLayer[],
	tokens: readonly (readonly LegacyLayer[])[]
): { project: number | null; tokens: (number | null)[]; moved: boolean } {
	const rate = (layers: readonly LegacyLayer[]) => firstSet(layers, (l) => l.rate_limit_per_minute);
	const project = zeroIsUnlimited(rate(service));
	const own = tokens.map(rate);
	const moved = project !== null && own.some((r) => r !== null && (r === 0 || r > project));
	return {
		project: moved ? null : project,
		tokens: own.map((r) => zeroIsUnlimited(moved ? (r ?? project) : r)),
		moved
	};
}
