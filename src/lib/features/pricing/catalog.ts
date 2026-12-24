/** The rows of the Models table: what connections list, joined with what is priced. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { EffectiveModelPrice } from '#lib/server/pricing.ts';
import { priceEntryFor, ratesOf, type RateCard } from './pricing';

export interface ServingConnection {
	id: string;
	slug: string;
	label: string;
	provider: string;
}

export interface ModelRow {
	model: string;
	/** highest priority first; empty for a model that is only known by its price */
	servedBy: ServingConnection[];
	/** ids of the providers it is listed under */
	providers: string[];
	/** the entry it is billed by, whose name can be shorter than the model's */
	price: EffectiveModelPrice | null;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/**
 * One row per listed model, plus one per price entry no connection lists.
 * `connections` are in the order the gateway uses, which `servedBy` keeps.
 */
export function modelRows(
	prices: readonly EffectiveModelPrice[],
	connections: readonly ServingConnection[],
	listed: Readonly<Record<string, readonly string[]>>
): ModelRow[] {
	const served = new Map<string, ServingConnection[]>();
	for (const connection of connections) {
		const { id, slug, label, provider } = connection;
		for (const model of new Set(listed[id] ?? [])) {
			const list = served.get(model) ?? [];
			list.push({ id, slug, label, provider });
			served.set(model, list);
		}
	}
	const listedNames = new Set([...served.keys()].map((model) => model.toLowerCase()));
	const rows = [...served].map(([model, servedBy]): ModelRow => ({
		model,
		servedBy,
		providers: [...new Set(servedBy.map((c) => c.provider))],
		price: priceEntryFor(prices, model)
	}));
	for (const price of prices) {
		if (listedNames.has(price.model)) continue;
		rows.push({
			model: price.model,
			servedBy: [],
			providers: price.provider ? [price.provider] : [],
			price
		});
	}
	return rows.sort((a, b) => byName(a.model, b.model));
}

/** Every name a client can call the model by. */
export function callableNames(row: ModelRow): string[] {
	return [row.model, ...row.servedBy.map((c) => `${c.slug}/${row.model}`)];
}

export const SORT_KEYS = ['model', 'input', 'output'] as const;
export type ModelSort = (typeof SORT_KEYS)[number];

export interface ModelView {
	q: string;
	provider: string;
	/** also models no connection lists */
	all: boolean;
	card: RateCard;
	sort: ModelSort;
	dir: 'asc' | 'desc';
}

/** Reads the view from the URL; unknown values fall back to the default. */
export function parseModelView(params: ReadonlyURLSearchParams): ModelView {
	const sort = SORT_KEYS.find((key) => key === params.get('sort')) ?? 'model';
	const dir = params.get('dir');
	return {
		q: params.get('q') ?? '',
		provider: params.get('provider') ?? '',
		all: params.get('show') === 'all',
		card: params.get('card') === 'long' ? 'long' : 'standard',
		sort,
		dir: dir === 'asc' || dir === 'desc' ? dir : defaultDir(sort)
	};
}

/** Names start at A, prices at the highest. */
export const defaultDir = (sort: ModelSort): 'asc' | 'desc' => (sort === 'model' ? 'asc' : 'desc');

/** The rows of a view. On the long card only models that have one are left. */
export function visibleModels(rows: readonly ModelRow[], view: ModelView): ModelRow[] {
	const q = view.q.trim().toLowerCase();
	const rate = (row: ModelRow) => {
		const rates = row.price && ratesOf(row.price, view.card);
		return rates && view.sort !== 'model' ? rates[view.sort] : null;
	};
	const kept = rows.filter(
		(row) =>
			(view.all || row.servedBy.length > 0) &&
			(!q || row.model.toLowerCase().includes(q)) &&
			(!view.provider || row.providers.includes(view.provider)) &&
			(view.card === 'standard' || (row.price !== null && ratesOf(row.price, 'long') !== null))
	);
	const sign = view.dir === 'asc' ? 1 : -1;
	return kept.sort((a, b) => {
		if (view.sort === 'model') return sign * byName(a.model, b.model);
		const [x, y] = [rate(a), rate(b)];
		// unpriced models stay at the end in both directions
		if (x === null || y === null) return Number(x === null) - Number(y === null);
		return sign * (x - y) || byName(a.model, b.model);
	});
}
