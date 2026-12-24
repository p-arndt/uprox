/** The built-in price list and the arithmetic that turns token counts into a cost. */
import { LONG_CONTEXT_MIN_PROMPT_TOKENS } from '#lib/features/pricing/pricing.ts';

/**
 * Built-in per-model token prices in USD per 1M tokens. These are no longer
 * consulted at runtime — cost is read from the `model_price` table, which is
 * the single source of truth. This list exists only to seed the platform
 * defaults (NULL-org rows) on first migration; see `getDefaultModelPrices`.
 * Prices are intentionally approximate — good enough for spend tracking.
 */
/**
 * A resolved per-1M-token price. `cacheRead`/`cacheWrite` are the provider
 * prompt-cache rates; when absent they fall back to multipliers of `in` (read
 * 0.1×, write 1.25×) inside {@link costFromPrice}. A cache *write* token is
 * still an input token: providers that don't surcharge writes simply bill it at
 * the plain input rate, so their rows set cacheWrite = in rather than leaving it
 * unset — the 1.25× fallback would otherwise overcharge them.
 */
export interface ModelPrice {
	in: number;
	out: number;
	cacheRead?: number;
	cacheWrite?: number;
	/**
	 * Long-context rates, billed for a request whose prompt reaches
	 * `longMinPromptTokens` (default {@link LONG_CONTEXT_MIN_PROMPT_TOKENS}). All
	 * are optional and only `longIn` decides the tier applies at all: a price with
	 * no `longIn` bills every request at the standard rates, which is what most
	 * models do.
	 */
	longIn?: number;
	longOut?: number;
	longCacheRead?: number;
	longCacheWrite?: number;
	/** Inclusive prompt-token threshold for the long card; unset = the 272k default. */
	longMinPromptTokens?: number;
}

/**
 * Prompt size at which a request flips to the long-context rate card. OpenAI
 * bills the *whole* request — input, cache traffic and output — at the higher
 * tier once the prompt reaches this many tokens. Re-exported from the shared
 * pricing module so the dashboard and the cost calc agree on one number.
 */
export { LONG_CONTEXT_MIN_PROMPT_TOKENS };

function round4(n: number): number {
	return Math.round(n * 1e4) / 1e4;
}
// Anthropic prices cache traffic as fixed multiples of the input price: reads at
// 0.1×, 5-minute writes at 1.25×. Seed those explicitly so the dashboard shows
// real numbers; the same ratios back the NULL fallback in costFromPrice.
const anthropic = (input: number, out: number): ModelPrice => ({
	in: input,
	out,
	cacheRead: round4(input * 0.1),
	cacheWrite: round4(input * 1.25)
});
// OpenAI's long-context tier is a flat uplift on the whole rate card: every
// input-side rate doubles and output goes up by half again.
const LONG_INPUT_MULT = 2;
const LONG_OUTPUT_MULT = 1.5;
// OpenAI/Azure discount cache reads by family: the GPT-5 series caches at 0.1×
// input, GPT-4.x/o-series at ~0.5×. Cache writes carry no surcharge up to
// GPT-5.5 (writeRatio stays 1× — a written token is billed as plain input); from
// the GPT-5.6 family on they cost 1.25× the uncached input rate, and GPT-5.6+
// reports the count in prompt_tokens_details.cache_write_tokens.
// `long` opts the model into the long-context rate card; the small GPT-5.4 tiers
// and everything older have a single rate card and leave it off.
const openai = (
	input: number,
	out: number,
	readRatio: number,
	writeRatio = 1,
	long = false
): ModelPrice => {
	const price: ModelPrice = {
		in: input,
		out,
		cacheRead: round4(input * readRatio),
		cacheWrite: round4(input * writeRatio)
	};
	if (!long) return price;
	const longIn = round4(input * LONG_INPUT_MULT);
	return {
		...price,
		longIn,
		longOut: round4(out * LONG_OUTPUT_MULT),
		longCacheRead: round4(longIn * readRatio),
		longCacheWrite: round4(longIn * writeRatio)
	};
};
// Gemini charges a cache-read discount but no per-token cache-write surcharge on
// its OpenAI-compatible surface (explicit caches are billed by storage time, not
// tokens), so writes stay at the plain input rate. Cached reads are billed at an
// explicit rate from the docs. The Pro models bill prompts over 200k tokens on
// a higher card, set per row; the Flash tiers have a single rate card.
const gemini = (input: number, out: number, cacheRead: number): ModelPrice => ({
	in: input,
	out,
	cacheRead,
	cacheWrite: input
});

export const DEFAULT_MODEL_PRICES: Record<string, ModelPrice> = {
	// OpenAI — GPT-6 series (released 2026-09; astra rolls out to a limited set of
	// orgs first). Same shape as GPT-5.6: reads 0.1×, writes 1.25×, long-context card.
	// GPT-6.1/6.2 cache reads at 0.05× input (GPT-6.0 keeps 0.1×).
	'gpt-6.2-astra': openai(8, 40, 0.05, 1.25, true),
	'gpt-6.2-sol': openai(2, 10, 0.05, 1.25, true),
	'gpt-6.1-sol': openai(2, 10, 0.05, 1.25, true),
	'gpt-6.1-terra': openai(1, 5, 0.05, 1.25, true),
	'gpt-6-astra': openai(10, 50, 0.1, 1.25, true),
	'gpt-6-sol': openai(2, 10, 0.1, 1.25, true),
	'gpt-6-luna': openai(0.1, 0.5, 0.1, 1.25, true),
	// OpenAI — GPT-5 series (most specific keys first, see lookup note below)
	'gpt-5.6-luna': openai(0.2, 1.2, 0.1, 1.25, true),
	'gpt-5.6-terra': openai(2, 12, 0.1, 1.25, true),
	'gpt-5.6-sol': openai(4, 20, 0.1, 1.25, true),
	// the pro tiers list no cached-input rate at all — they don't discount cache
	// traffic, so reads and writes both bill as plain input (readRatio 1).
	'gpt-5.5-pro': openai(30, 180, 1, 1, true),
	'gpt-5.5': openai(5, 30, 0.1, 1, true),
	'gpt-5.4-pro': openai(30, 180, 1, 1, true),
	// the mini/nano tiers are single-rate-card: no long-context uplift
	'gpt-5.4-mini': openai(0.75, 4.5, 0.1),
	'gpt-5.4-nano': openai(0.2, 1.25, 0.1),
	'gpt-5.4': openai(2.5, 15, 0.1, 1, true),
	// older GPT-5 releases: single rate card, cache reads at 0.1×
	'gpt-5.2-pro': openai(21, 168, 1),
	'gpt-5.2': openai(1.75, 14, 0.1),
	'gpt-5.1': openai(1.25, 10, 0.1),
	'gpt-5-pro': openai(15, 120, 1),
	'gpt-5-mini': openai(0.25, 2, 0.1),
	'gpt-5-nano': openai(0.05, 0.4, 0.1),
	'gpt-5': openai(1.25, 10, 0.1),
	// OpenAI — older models (GPT-4o caches reads at 0.5× input, GPT-4.1 / o3 at 0.25×)
	'gpt-4o': openai(2.5, 10, 0.5),
	'gpt-4o-mini': openai(0.15, 0.6, 0.5),
	'gpt-4.1': openai(2, 8, 0.25),
	'gpt-4.1-mini': openai(0.4, 1.6, 0.25),
	o3: openai(2, 8, 0.25),
	// OpenAI — speech-to-text (token-billed models only). gpt-4o-transcribe and
	// its mini report token usage, so they cost like a text model; `in` is the
	// text-input rate (audio-input tokens aren't separable in the usage figure).
	// whisper-1 is billed per audio-minute, not per token — it reports no usage,
	// so it's intentionally absent and its requests carry a null cost.
	'gpt-4o-transcribe': openai(2.5, 10, 0.5),
	'gpt-4o-mini-transcribe': openai(1.25, 5, 0.5),
	// OpenAI — image generation and editing (/images/generations, /images/edits).
	// The gpt-image family is token-billed and reports usage, so it prices like a
	// text model: `in` is the text-input rate and `out` the image-output rate.
	// Image *input* tokens (the source images an edit uploads) are billed higher
	// upstream — $10/Mtok for gpt-image-1, $8 for the 1.5/2 tiers — but the usage
	// figure only splits them under input_tokens_details, which the cost calc
	// folds into one input count; edits with large source images are therefore
	// under-costed here. Cache reads run at 0.25× the input rate (0.1× on mini).
	// dall-e-2/3 are billed per generated image, not per token, and report no
	// usage at all — intentionally absent, so their requests carry a null cost.
	'gpt-image-2.6-sunburst': openai(5, 30, 0.25),
	'gpt-image-2.6-flare': openai(5, 30, 0.25),
	'gpt-image-2.5-sunburst': openai(5, 30, 0.25),
	'gpt-image-2.5-flare': openai(5, 30, 0.25),
	'gpt-image-2': openai(5, 30, 0.25),
	'gpt-image-1.5': openai(5, 32, 0.25),
	'gpt-image-1-mini': openai(2, 8, 0.1),
	'gpt-image-1': openai(5, 40, 0.25),
	'chatgpt-image-latest': openai(5, 32, 0.25),
	// OpenAI — embeddings (input-only; no output tokens and no prompt caching)
	'text-embedding-3-small': { in: 0.02, out: 0 },
	'text-embedding-3-large': { in: 0.13, out: 0 },
	// Anthropic — Claude 5 series. The 5.1+ Fable/Mythos tiers cache reads at
	// 0.025× input, Opus/Sonnet 5.5 at 0.05×; everything else keeps 0.1×. The
	// versioned keys must stay: without them prefix matching would bill e.g.
	// claude-fable-5-2 at the claude-fable-5 rate.
	'claude-fable-5-2': { ...anthropic(8, 40), cacheRead: 0.2 },
	'claude-mythos-5-2': { ...anthropic(8, 40), cacheRead: 0.2 },
	'claude-fable-5-1': { ...anthropic(10, 50), cacheRead: 0.25 },
	'claude-mythos-5-1': { ...anthropic(10, 50), cacheRead: 0.25 },
	'claude-fable-5': anthropic(10, 50),
	'claude-mythos-5': anthropic(10, 50),
	'claude-opus-5-5': { ...anthropic(4, 20), cacheRead: 0.2 },
	'claude-sonnet-5-5': { ...anthropic(2, 10), cacheRead: 0.1 },
	// Haiku 5.5 bills a prompt *over* 100k tokens (cache reads/writes included)
	// at 5× every rate — hence the inclusive threshold of 100_001.
	'claude-haiku-5-5': {
		...anthropic(0.1, 0.5),
		longIn: 0.5,
		longOut: 2.5,
		longCacheRead: 0.05,
		longCacheWrite: 0.625,
		longMinPromptTokens: 100_001
	},
	'claude-opus-5': anthropic(5, 25),
	// The launch "introductory" $2/$10 became the standard price; the announced
	// rise to $3/$15 on 2026-09-01 was cancelled.
	'claude-sonnet-5': anthropic(2, 10),
	// Anthropic — current Claude 4.x series
	'claude-opus-4-8': anthropic(5, 25),
	'claude-opus-4-7': anthropic(5, 25),
	'claude-opus-4-6': anthropic(5, 25),
	'claude-opus-4-5': anthropic(5, 25),
	'claude-opus-4-1': anthropic(15, 75),
	'claude-sonnet-4-6': anthropic(3, 15),
	'claude-sonnet-4-5': anthropic(3, 15),
	'claude-haiku-4-5': anthropic(1, 5),
	// Anthropic — older models
	'claude-3-5-sonnet': anthropic(3, 15),
	'claude-3-5-haiku': anthropic(0.8, 4),
	'claude-sonnet-4': anthropic(3, 15),
	// Google Gemini — Gemini 4 series. Carbon and Argon are on INTRODUCTORY pricing
	// through 2026-11-30; from 2026-12-01 they double to $4 / $20 / $0.20.
	'gemini-4-carbon': gemini(2, 10, 0.1),
	'gemini-4-argon': gemini(2, 10, 0.1),
	'gemini-4-neon': gemini(3, 15, 0.15),
	'gemini-4-hydrogen': gemini(1.5, 7.5, 0.075),
	// Google Gemini — current Gemini 3 series (cache reads at the docs' explicit rate)
	// 3.8, 3.7 and 3.6 Flash share one rate card and are on INTRODUCTORY pricing
	// through 2026-12-31; on 2027-01-01 every rate doubles to $1.50 / $7.50 / $0.15,
	// so these rows need updating then.
	'gemini-3.8-flash': gemini(0.75, 3.75, 0.075),
	'gemini-3.7-flash': gemini(0.75, 3.75, 0.075),
	'gemini-3.6-flash': gemini(0.75, 3.75, 0.075),
	// the -lite key must exist, or prefix matching bills it as gemini-3.5-flash
	'gemini-3.5-flash-lite': gemini(0.3, 2.5, 0.03),
	'gemini-3.5-flash': gemini(1.5, 9, 0.15),
	'gemini-3-flash': gemini(0.5, 3, 0.05),
	// Gemini Pro bills prompts over 200k tokens on a higher card
	'gemini-3.1-pro': {
		...gemini(2, 12, 0.2),
		longIn: 4,
		longOut: 18,
		longCacheRead: 0.4,
		longCacheWrite: 4,
		longMinPromptTokens: 200_001
	},
	'gemini-3.1-flash-lite': gemini(0.25, 1.5, 0.025),
	// Google Gemini — 2.5 series (cache reads ~0.1× input)
	'gemini-2.5-pro': {
		...gemini(1.25, 10, 0.125),
		longIn: 2.5,
		longOut: 15,
		longCacheRead: 0.25,
		longCacheWrite: 2.5,
		longMinPromptTokens: 200_001
	},
	'gemini-2.5-flash-lite': gemini(0.1, 0.4, 0.01),
	'gemini-2.5-flash': gemini(0.3, 2.5, 0.03),
	// Google Gemini — embeddings (input-only; no output tokens, no prompt caching)
	'gemini-embedding-001': { in: 0.15, out: 0 },
	'gemini-embedding-2': { in: 0.2, out: 0 }
};

// Fallback cache-rate multipliers of the input price when a price is unset —
// only custom rows leave them null, since every default sets both explicitly.
// 1.25× fits the two providers that report cache-write tokens at all (Anthropic
// and GPT-5.6+); both surcharge writes at exactly that rate.
const FALLBACK_CACHE_READ_MULT = 0.1;
const FALLBACK_CACHE_WRITE_MULT = 1.25;

/**
 * Which rate card a request billed against. Recorded on the audit row so the
 * cost analysis can slice spend by tier: a long-context request costs 2×/1.5×
 * its standard self, and without this the jump is invisible in the totals.
 */
export type ContextTier = 'standard' | 'long';

/**
 * The tier a prompt of this size falls into — the single definition of the
 * rule, used both to pick the rates and to label the request.
 */
export function contextTierForPromptTokens(price: ModelPrice, promptTokens: number): ContextTier {
	return price.longIn != null &&
		promptTokens >= (price.longMinPromptTokens ?? LONG_CONTEXT_MIN_PROMPT_TOKENS)
		? 'long'
		: 'standard';
}

/**
 * The rate card a request of this prompt size bills against: the long-context
 * one once the prompt reaches its threshold (`longMinPromptTokens`, default {@link LONG_CONTEXT_MIN_PROMPT_TOKENS}), else the
 * standard one. Models without a long-context rate (`longIn` unset) always bill
 * standard. Within the long card an unset cache rate stays unset, so the
 * multiplier fallback below applies to the long input rate.
 */
export function tierForPromptTokens(
	price: ModelPrice,
	promptTokens: number
): Pick<ModelPrice, 'in' | 'out' | 'cacheRead' | 'cacheWrite'> {
	const longIn = price.longIn;
	if (longIn == null || contextTierForPromptTokens(price, promptTokens) === 'standard')
		return price;
	return {
		in: longIn,
		out: price.longOut ?? price.out,
		cacheRead: price.longCacheRead,
		cacheWrite: price.longCacheWrite
	};
}

/**
 * Compute USD cost from a resolved per-1M-token price and token counts.
 *
 * `promptTokens` is the *total* input volume including any cache read/write
 * tokens (OpenAI's `prompt_tokens` already is; the gateway folds Anthropic's
 * separate cache counts into it). It also selects the rate card: a prompt at or
 * above the long-context threshold bills the entire request — output included —
 * at the model's long-context rates. The full-price portion is what's left after
 * subtracting the cache tokens, which are billed at their own rates. When a
 * cache rate is unset it falls back to a multiple of the input price.
 */
export function costFromPrice(
	price: ModelPrice,
	promptTokens: number,
	completionTokens: number | undefined,
	cacheReadTokens = 0,
	cacheWriteTokens = 0
): number {
	const tier = tierForPromptTokens(price, promptTokens);
	const cacheReadRate = tier.cacheRead ?? tier.in * FALLBACK_CACHE_READ_MULT;
	const cacheWriteRate = tier.cacheWrite ?? tier.in * FALLBACK_CACHE_WRITE_MULT;
	const fullPriceInput = Math.max(0, promptTokens - cacheReadTokens - cacheWriteTokens);
	const cost =
		(fullPriceInput * tier.in +
			cacheReadTokens * cacheReadRate +
			cacheWriteTokens * cacheWriteRate +
			(completionTokens ?? 0) * tier.out) /
		1_000_000;
	// Round to 8 decimals: rounding to 1e-6 floored cheap models (e.g. gpt-5.4-nano)
	// to 0 on small requests, since their per-token cost is well below a micro-dollar.
	return Math.round(cost * 1e8) / 1e8;
}

/** Price-map keys, longest first, memoized per map object. */
const sortedKeysCache = new WeakMap<Record<string, ModelPrice>, string[]>();

function keysLongestFirst(prices: Record<string, ModelPrice>): string[] {
	let keys = sortedKeysCache.get(prices);
	if (!keys) {
		keys = Object.keys(prices).sort((a, b) => b.length - a.length);
		sortedKeysCache.set(prices, keys);
	}
	return keys;
}

/**
 * Resolve the longest-prefix price for a model from a price map: an exact key
 * wins, otherwise the longest key the model name starts with — e.g.
 * "gpt-5.4-mini-2026" resolves to "gpt-5.4-mini", not "gpt-5.4". The model name
 * is matched case-insensitively; keys are expected lower-case (as stored).
 *
 * This is the single price resolver: the gateway's cost estimate and the usage
 * analytics' rate cards both go through it. The sorted key list is memoized per
 * map object, so treat a price map as immutable once it has been resolved against.
 */
export function resolvePrice(prices: Record<string, ModelPrice>, model: string): ModelPrice | null {
	const m = model.toLowerCase();
	if (Object.hasOwn(prices, m)) return prices[m] ?? null;
	const key = keysLongestFirst(prices).find((k) => m.startsWith(k));
	return key ? (prices[key] ?? null) : null;
}
