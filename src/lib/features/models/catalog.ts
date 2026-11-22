/**
 * The Models catalog's URL state and filtering. Every control on the list is a
 * query param, so a filtered view can be shared and survives a reload. This file
 * is client-safe: the server parses the same params the toolbar writes.
 */

export const ANY = 'all';
/** the URL value for models whose provider is neither stored nor inferable */
export const OTHER_PROVIDER = 'other';

/** Input price per 1M tokens below which a model is "cheap" */
export const CHEAP_BELOW_INPUT = 1;
/** Input price per 1M tokens from which a model is "premium" */
export const PREMIUM_FROM_INPUT = 10;

export const PRICE_BANDS = ['cheap', 'mid', 'premium'] as const;
export type PriceBand = (typeof PRICE_BANDS)[number];

export const PRICE_BAND_LABELS: Record<PriceBand, string> = {
	cheap: `Cheap · under $${CHEAP_BELOW_INPUT}`,
	mid: `Mid · $${CHEAP_BELOW_INPUT}–${PREMIUM_FROM_INPUT}`,
	premium: `Premium · $${PREMIUM_FROM_INPUT}+`
};

/** The band a model falls in, judged by its standard input price. */
export function priceBandOf(inputPerMtok: number): PriceBand {
	if (inputPerMtok < CHEAP_BELOW_INPUT) return 'cheap';
	if (inputPerMtok < PREMIUM_FROM_INPUT) return 'mid';
	return 'premium';
}

export interface CatalogFilters {
	/** free text, matched against the model name */
	q: string;
	/** a provider id, OTHER_PROVIDER, or ANY */
	provider: string;
	band: PriceBand | typeof ANY;
	/** only models with gateway traffic this month */
	used: boolean;
}

/** The fields the filters read; the server's catalog rows carry all of them. */
export interface FilterableModel {
	model: string;
	providerId: string | null;
	inputPerMtok: number;
	requests: number;
}

export function parseCatalogFilters(params: URLSearchParams): CatalogFilters {
	const band = params.get('band');
	return {
		q: (params.get('q') ?? '').trim().slice(0, 100),
		provider: params.get('provider') || ANY,
		band: (PRICE_BANDS as readonly string[]).includes(band ?? '') ? (band as PriceBand) : ANY,
		used: params.get('used') === '1'
	};
}

/** The rows that pass every filter, in their incoming order. */
export function filterCatalog<T extends FilterableModel>(models: T[], f: CatalogFilters): T[] {
	const q = f.q.toLowerCase();
	return models.filter((m) => {
		if (q && !m.model.toLowerCase().includes(q)) return false;
		if (f.provider !== ANY && (m.providerId ?? OTHER_PROVIDER) !== f.provider) return false;
		if (f.band !== ANY && priceBandOf(m.inputPerMtok) !== f.band) return false;
		if (f.used && m.requests === 0) return false;
		return true;
	});
}

export interface ProviderOption {
	value: string;
	label: string;
	count: number;
}

/**
 * One provider option per provider that has at least one model, labelled from
 * `labelOf`, alphabetical, with "Other" last for models that have none.
 */
export function providerOptionsFor(
	models: { providerId: string | null }[],
	labelOf: (id: string) => string
): ProviderOption[] {
	const counts = new Map<string, number>();
	for (const m of models) {
		const key = m.providerId ?? OTHER_PROVIDER;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return [...counts]
		.map(([value, count]) => ({
			value,
			label: value === OTHER_PROVIDER ? 'Other' : labelOf(value),
			count
		}))
		.sort((a, b) => {
			if (a.value === OTHER_PROVIDER) return 1;
			if (b.value === OTHER_PROVIDER) return -1;
			return a.label.localeCompare(b.label);
		});
}

/**
 * The query string that results from changing some params. A param set to null,
 * "" or its default ("all") is dropped. Returns "" or a string starting with "?".
 */
export function searchWith(current: URLSearchParams, patch: Record<string, string | null>): string {
	const next = new URLSearchParams(current);
	for (const [key, value] of Object.entries(patch)) {
		if (value === null || value === '' || value === ANY) next.delete(key);
		else next.set(key, value);
	}
	const qs = next.toString();
	return qs ? `?${qs}` : '';
}
