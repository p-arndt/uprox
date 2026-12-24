/** Client-side pricing rules of the Models page. */
import type { EffectiveModelPrice } from '#lib/server/pricing.ts';

/**
 * Prompt size at which a request flips to a model's long-context rate card.
 * Defined here rather than in the server price module so the dashboard can label
 * the tier without pulling server code into the client bundle; the cost
 * calculation imports this same constant.
 */
export const LONG_CONTEXT_MIN_PROMPT_TOKENS = 272_000;

/** What a blank cache price means; the cost calculation uses the same factors. */
export const CACHE_READ_FACTOR = 0.1;
export const CACHE_WRITE_FACTOR = 1.25;

export type RateCard = 'standard' | 'long';

export interface Rate {
	value: number;
	/** derived from the input price because no cache price is set */
	auto: boolean;
}

export interface Rates {
	input: number;
	output: number;
	cacheRead: Rate;
	cacheWrite: Rate;
}

const cacheRate = (set: number | null, input: number, factor: number): Rate =>
	set === null
		? // floating point would otherwise show 0.30000000000000004
			{ value: Math.round(input * factor * 1e4) / 1e4, auto: true }
		: { value: set, auto: false };

/** What a request is billed on a rate card; null when the model has no long one. */
export function ratesOf(price: EffectiveModelPrice, card: RateCard): Rates | null {
	if (card === 'long') {
		const input = price.longInputPerMtok;
		if (input === null) return null;
		return {
			input,
			output: price.longOutputPerMtok ?? price.outputPerMtok,
			cacheRead: cacheRate(price.longCacheReadPerMtok, input, CACHE_READ_FACTOR),
			cacheWrite: cacheRate(price.longCacheWritePerMtok, input, CACHE_WRITE_FACTOR)
		};
	}
	const input = price.inputPerMtok;
	return {
		input,
		output: price.outputPerMtok,
		cacheRead: cacheRate(price.cacheReadPerMtok, input, CACHE_READ_FACTOR),
		cacheWrite: cacheRate(price.cacheWritePerMtok, input, CACHE_WRITE_FACTOR)
	};
}

/** The prompt size the long card starts at. */
export function longThreshold(price: EffectiveModelPrice): number {
	return price.longMinPromptTokens ?? LONG_CONTEXT_MIN_PROMPT_TOKENS;
}

/** USD per million tokens with 2 to 4 decimals, as many as are stored. */
export function formatRate(value: number): string {
	return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/** Decimals after the point, to line up a column of rates. */
export const rateDecimals = (value: number): number => formatRate(value).split('.')[1]?.length ?? 0;

/**
 * The entry a model is billed by: its own, else the longest name it starts with.
 * Same rule as `resolvePrice` on the server, but it returns the entry.
 */
export function priceEntryFor<T extends { model: string }>(
	entries: readonly T[],
	model: string
): T | null {
	const name = model.toLowerCase();
	let best: T | null = null;
	for (const entry of entries) {
		if (entry.model === name) return entry;
		if (name.startsWith(entry.model) && entry.model.length > (best?.model.length ?? 0)) {
			best = entry;
		}
	}
	return best;
}

/** What a model costs once its custom price is gone. */
export function priceAfterReset(
	entries: readonly EffectiveModelPrice[],
	price: EffectiveModelPrice
): { input: number; output: number; from: string } | null {
	if (price.defaultInputPerMtok !== null && price.defaultOutputPerMtok !== null) {
		return {
			input: price.defaultInputPerMtok,
			output: price.defaultOutputPerMtok,
			from: price.model
		};
	}
	const next = priceEntryFor(
		entries.filter((entry) => entry.model !== price.model),
		price.model
	);
	return next && { input: next.inputPerMtok, output: next.outputPerMtok, from: next.model };
}
