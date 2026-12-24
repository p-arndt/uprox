import { describe, it, expect, assert } from 'vitest';
import {
	costFromPrice,
	contextTierForPromptTokens,
	resolvePrice,
	DEFAULT_MODEL_PRICES,
	LONG_CONTEXT_MIN_PROMPT_TOKENS
} from '#lib/server/model-prices.ts';

describe('costFromPrice', () => {
	const price = { in: 2.5, out: 10 }; // gpt-4o, USD per 1M tokens

	it('computes input + output cost per million tokens', () => {
		// 1M input @ $2.5 + 1M output @ $10 = $12.5
		expect(costFromPrice(price, 1_000_000, 1_000_000)).toBe(12.5);
	});

	it('treats missing completion tokens as zero', () => {
		expect(costFromPrice(price, 1_000_000, undefined)).toBe(2.5);
	});

	it('rounds to 8 decimals so cheap models do not floor to zero', () => {
		const nano = { in: 0.2, out: 1.25 };
		// 10 input tokens → 10 * 0.2 / 1e6 = 0.000002 → preserved at 8 decimals
		expect(costFromPrice(nano, 10, 0)).toBe(0.000002);
	});
});

describe('embedding default prices', () => {
	it('ships defaults for the two current OpenAI embedding models', () => {
		expect(DEFAULT_MODEL_PRICES['text-embedding-3-small']).toEqual({ in: 0.02, out: 0 });
		expect(DEFAULT_MODEL_PRICES['text-embedding-3-large']).toEqual({ in: 0.13, out: 0 });
	});

	it('prices an embedding request on its input tokens only (no output cost)', () => {
		const small = DEFAULT_MODEL_PRICES['text-embedding-3-small'];
		assert(small);
		// 1M input tokens @ $0.02; embeddings report 0 completion tokens
		expect(costFromPrice(small, 1_000_000, 0)).toBe(0.02);
	});
});

describe('costFromPrice with cache tokens', () => {
	it('discounts OpenAI cached reads within the total input (gpt-4o, 0.5×)', () => {
		const price = { in: 2.5, out: 10, cacheRead: 1.25 };
		// prompt_tokens already includes cached_tokens: 1M total, 800k cached.
		// full-price = 200k @ $2.5 + 800k @ $1.25 = 0.5 + 1.0 = $1.5
		expect(costFromPrice(price, 1_000_000, 0, 800_000, 0)).toBe(1.5);
	});

	it('adds Anthropic cache read + write on top of base input', () => {
		const price = { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75 };
		// gateway folds Anthropic counts into the total: 100 base + 5000 read + 2000 write.
		// 100 @ $3 + 5000 @ $0.3 + 2000 @ $3.75 = 300 + 1500 + 7500 = $0.0093 per 1M
		expect(costFromPrice(price, 7100, 0, 5000, 2000)).toBe(0.0093);
	});

	it('falls back to input-price multipliers when cache rates are unset', () => {
		const price = { in: 3, out: 15 };
		// read fallback 0.1×: 1M cached read @ $0.3 = $0.3
		expect(costFromPrice(price, 1_000_000, 0, 1_000_000, 0)).toBe(0.3);
		// write fallback 1.25×: 1M cache write @ $3.75 = $3.75
		expect(costFromPrice(price, 1_000_000, 0, 0, 1_000_000)).toBe(3.75);
	});

	it('clamps the full-price portion to zero if cache tokens exceed input', () => {
		const price = { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75 };
		// defensive: never bills negative full-price input
		expect(costFromPrice(price, 1000, 0, 800, 800)).toBe((800 * 0.3 + 800 * 3.75) / 1e6);
	});
});

describe('per-model long-context threshold (Haiku 5.5: over 100k)', () => {
	const haiku = DEFAULT_MODEL_PRICES['claude-haiku-5-5'];
	assert(haiku);

	it('bills exactly 100k prompt tokens on the standard card', () => {
		expect(contextTierForPromptTokens(haiku, 100_000)).toBe('standard');
		expect(costFromPrice(haiku, 100_000, 1_000)).toBe((100_000 * 0.1 + 1_000 * 0.5) / 1e6);
	});

	it('flips the whole request — cache traffic counted in the prompt — above 100k', () => {
		expect(contextTierForPromptTokens(haiku, 100_001)).toBe('long');
		// 150k prompt = 120k cache reads + 10k writes + 20k fresh, 1k out
		expect(costFromPrice(haiku, 150_000, 1_000, 120_000, 10_000)).toBe(
			Math.round(((20_000 * 0.5 + 120_000 * 0.05 + 10_000 * 0.625 + 1_000 * 2.5) / 1e6) * 1e8) / 1e8
		);
	});

	it('keeps the 272k default for prices without their own threshold', () => {
		const p = { in: 1, out: 1, longIn: 2 };
		expect(contextTierForPromptTokens(p, LONG_CONTEXT_MIN_PROMPT_TOKENS - 1)).toBe('standard');
		expect(contextTierForPromptTokens(p, LONG_CONTEXT_MIN_PROMPT_TOKENS)).toBe('long');
	});
});

describe('long-context pricing', () => {
	const sol = DEFAULT_MODEL_PRICES['gpt-5.6-sol'];
	assert(sol);

	it('bills the standard card right up to the threshold', () => {
		// 1 token below: 271_999 @ $4/1M
		expect(costFromPrice(sol, LONG_CONTEXT_MIN_PROMPT_TOKENS - 1, 0)).toBe(
			((LONG_CONTEXT_MIN_PROMPT_TOKENS - 1) * 4) / 1e6
		);
	});

	it('flips the whole request — output included — at the threshold', () => {
		// exactly at the threshold: input @ $8/1M and output @ $30/1M, not $4/$20
		expect(costFromPrice(sol, LONG_CONTEXT_MIN_PROMPT_TOKENS, 1_000)).toBe(
			(LONG_CONTEXT_MIN_PROMPT_TOKENS * 8 + 1_000 * 30) / 1e6
		);
	});

	it('prices long-context cache traffic at the long rates', () => {
		// 300k prompt = 200k cache reads + 50k cache writes + 50k fresh input
		// 50k @ $8 + 200k @ $0.80 + 50k @ $10 + 1k out @ $30
		expect(costFromPrice(sol, 300_000, 1_000, 200_000, 50_000)).toBe(
			(50_000 * 8 + 200_000 * 0.8 + 50_000 * 10 + 1_000 * 30) / 1e6
		);
	});

	it('keeps single-rate-card models on the standard rates at any prompt size', () => {
		const nano = DEFAULT_MODEL_PRICES['gpt-5.4-nano'];
		assert(nano);
		expect(nano.longIn).toBeUndefined();
		expect(costFromPrice(nano, 1_000_000, 0)).toBe(0.2);
	});

	it('labels the tier the request billed against', () => {
		const nano = DEFAULT_MODEL_PRICES['gpt-5.4-nano'];
		assert(nano);
		expect(contextTierForPromptTokens(sol, LONG_CONTEXT_MIN_PROMPT_TOKENS - 1)).toBe('standard');
		expect(contextTierForPromptTokens(sol, LONG_CONTEXT_MIN_PROMPT_TOKENS)).toBe('long');
		// a single-rate-card model never leaves the standard tier, however long the
		// prompt — labelling it 'long' would claim an uplift it was never charged
		expect(contextTierForPromptTokens(nano, 1_000_000)).toBe('standard');
	});

	it('falls back to the long input rate for an unset long cache rate', () => {
		// a custom row with a long card but no long cache rates: read 0.1× / write
		// 1.25× of the *long* input price, not the standard one
		const price = { in: 3, out: 15, longIn: 6, longOut: 22.5 };
		expect(costFromPrice(price, 300_000, 0, 300_000, 0)).toBe((300_000 * 0.6) / 1e6);
		expect(costFromPrice(price, 300_000, 0, 0, 300_000)).toBe((300_000 * 7.5) / 1e6);
	});
});

describe('cache default prices', () => {
	it('seeds Anthropic cache reads at 0.1× and writes at 1.25× input', () => {
		expect(DEFAULT_MODEL_PRICES['claude-sonnet-4-6']).toEqual({
			in: 3,
			out: 15,
			cacheRead: 0.3,
			cacheWrite: 3.75
		});
	});

	it('seeds the Claude 5 series, cache rates included', () => {
		// cacheWrite is Anthropic's 5-minute TTL rate (1.25× input). The 1-hour TTL
		// write costs 2× input upstream, which a single cache_write column can't
		// express — those writes are billed here at the 5m rate.
		expect(DEFAULT_MODEL_PRICES['claude-fable-5']).toEqual({
			in: 10,
			out: 50,
			cacheRead: 1,
			cacheWrite: 12.5
		});
		expect(DEFAULT_MODEL_PRICES['claude-mythos-5']).toEqual({
			in: 10,
			out: 50,
			cacheRead: 1,
			cacheWrite: 12.5
		});
		expect(DEFAULT_MODEL_PRICES['claude-opus-5']).toEqual({
			in: 5,
			out: 25,
			cacheRead: 0.5,
			cacheWrite: 6.25
		});
		expect(DEFAULT_MODEL_PRICES['claude-opus-4-8']).toEqual({
			in: 5,
			out: 25,
			cacheRead: 0.5,
			cacheWrite: 6.25
		});
		expect(DEFAULT_MODEL_PRICES['claude-opus-5-5']).toEqual({
			in: 4,
			out: 20,
			cacheRead: 0.2,
			cacheWrite: 5
		});
		expect(DEFAULT_MODEL_PRICES['claude-fable-5-2']).toEqual({
			in: 8,
			out: 40,
			cacheRead: 0.2,
			cacheWrite: 10
		});
		expect(DEFAULT_MODEL_PRICES['claude-fable-5-1']).toEqual({
			in: 10,
			out: 50,
			cacheRead: 0.25,
			cacheWrite: 12.5
		});
		expect(DEFAULT_MODEL_PRICES['claude-sonnet-5-5']).toEqual({
			in: 2,
			out: 10,
			cacheRead: 0.1,
			cacheWrite: 2.5
		});
		expect(DEFAULT_MODEL_PRICES['claude-haiku-5-5']).toEqual({
			in: 0.1,
			out: 0.5,
			cacheRead: 0.01,
			cacheWrite: 0.125,
			longIn: 0.5,
			longOut: 2.5,
			longCacheRead: 0.05,
			longCacheWrite: 0.625,
			longMinPromptTokens: 100_001
		});
		// point releases must not fall through to their base model's price
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'claude-fable-5-2')).toBe(
			DEFAULT_MODEL_PRICES['claude-fable-5-2']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gemini-3.5-flash-lite')).toBe(
			DEFAULT_MODEL_PRICES['gemini-3.5-flash-lite']
		);
		expect(DEFAULT_MODEL_PRICES['claude-sonnet-5']).toEqual({
			in: 2,
			out: 10,
			cacheRead: 0.2,
			cacheWrite: 2.5
		});
	});

	it('resolves dated Claude 5 ids without colliding with the 4.x rows', () => {
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'claude-opus-5-20260115')).toBe(
			DEFAULT_MODEL_PRICES['claude-opus-5']
		);
		// the longer key must win over its "claude-opus-5" prefix
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'claude-opus-5-5')).toBe(
			DEFAULT_MODEL_PRICES['claude-opus-5-5']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'claude-sonnet-5')).toBe(
			DEFAULT_MODEL_PRICES['claude-sonnet-5']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'claude-opus-4-8')).toBe(
			DEFAULT_MODEL_PRICES['claude-opus-4-8']
		);
	});

	it('seeds pre-5.6 OpenAI writes at the plain input rate (no surcharge)', () => {
		// GPT-5 series reads at 0.1×, GPT-4o at 0.5×; neither surcharges writes, so
		// cacheWrite == in. Leaving it unset would hand these models the 1.25×
		// fallback and overcharge every cache write the provider reports.
		expect(DEFAULT_MODEL_PRICES['gpt-5.4']).toMatchObject({
			in: 2.5,
			out: 15,
			cacheRead: 0.25,
			cacheWrite: 2.5
		});
		expect(DEFAULT_MODEL_PRICES['gpt-4o']).toEqual({
			in: 2.5,
			out: 10,
			cacheRead: 1.25,
			cacheWrite: 2.5
		});
	});

	it('seeds the GPT-5.6 tiers, which bill cache writes at 1.25× input', () => {
		expect(DEFAULT_MODEL_PRICES['gpt-5.6-sol']).toEqual({
			in: 4,
			out: 20,
			cacheRead: 0.4,
			cacheWrite: 5,
			longIn: 8,
			longOut: 30,
			longCacheRead: 0.8,
			longCacheWrite: 10
		});
		expect(DEFAULT_MODEL_PRICES['gpt-5.6-terra']).toEqual({
			in: 2,
			out: 12,
			cacheRead: 0.2,
			cacheWrite: 2.5,
			longIn: 4,
			longOut: 18,
			longCacheRead: 0.4,
			longCacheWrite: 5
		});
		expect(DEFAULT_MODEL_PRICES['gpt-5.6-luna']).toEqual({
			in: 0.2,
			out: 1.2,
			cacheRead: 0.02,
			cacheWrite: 0.25,
			longIn: 0.4,
			longOut: 1.8,
			longCacheRead: 0.04,
			longCacheWrite: 0.5
		});
	});

	it('seeds the GPT-6 tiers on the GPT-5.6 rate-card shape', () => {
		expect(DEFAULT_MODEL_PRICES['gpt-6-astra']).toEqual({
			in: 10,
			out: 50,
			cacheRead: 1,
			cacheWrite: 12.5,
			longIn: 20,
			longOut: 75,
			longCacheRead: 2,
			longCacheWrite: 25
		});
		expect(DEFAULT_MODEL_PRICES['gpt-6-sol']).toMatchObject({ in: 2, out: 10, cacheRead: 0.2 });
		expect(DEFAULT_MODEL_PRICES['gpt-6-luna']).toMatchObject({
			in: 0.1,
			out: 0.5,
			cacheRead: 0.01,
			cacheWrite: 0.125
		});
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-6-sol-2026-09-22')).toBe(
			DEFAULT_MODEL_PRICES['gpt-6-sol']
		);
	});

	it('prices a GPT-5.6 request with both cache reads and writes', () => {
		const price = DEFAULT_MODEL_PRICES['gpt-5.6-sol'];
		assert(price);
		// prompt_tokens 10k = 6k cache reads + 3k cache writes + 1k fresh input.
		// 1k @ $4 + 6k @ $0.4 + 3k @ $5 + 500 out @ $20
		// = 4000 + 2400 + 15000 + 10000 = 31400 per 1M = $0.0314
		expect(costFromPrice(price, 10_000, 500, 6_000, 3_000)).toBe(0.0314);
	});

	it('bills a pre-5.6 OpenAI cache write as plain input, never at the 1.25× fallback', () => {
		const price = DEFAULT_MODEL_PRICES['gpt-5.5'];
		assert(price);
		expect(price.cacheWrite).toBe(price.in);
		expect(price.longCacheWrite).toBe(price.longIn);
		// 200k written tokens must cost the same as 200k ordinary input tokens,
		// not the 1.25× the unset-rate fallback would charge.
		expect(costFromPrice(price, 200_000, 0, 0, 200_000)).toBe(
			costFromPrice(price, 200_000, 0, 0, 0)
		);
	});

	it('leaves the pro tiers without a cache discount — they bill cache traffic as input', () => {
		for (const model of ['gpt-5.5-pro', 'gpt-5.4-pro']) {
			const price = DEFAULT_MODEL_PRICES[model];
			assert(price);
			expect(price.cacheRead).toBe(price.in);
			expect(price.cacheWrite).toBe(price.in);
		}
	});

	it('resolves dated GPT-5.6 ids to their tier price', () => {
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-5.6-luna-2026-02-16')).toBe(
			DEFAULT_MODEL_PRICES['gpt-5.6-luna']
		);
	});

	it('seeds Gemini with a cache read discount and no write surcharge', () => {
		expect(DEFAULT_MODEL_PRICES['gemini-2.5-flash']).toEqual({
			in: 0.3,
			out: 2.5,
			cacheRead: 0.03,
			cacheWrite: 0.3
		});
		expect(DEFAULT_MODEL_PRICES['gemini-3.5-flash']).toEqual({
			in: 1.5,
			out: 9,
			cacheRead: 0.15,
			cacheWrite: 1.5
		});
		// embedding model: input-only, no output cost and no cache rate
		expect(DEFAULT_MODEL_PRICES['gemini-embedding-001']).toEqual({ in: 0.15, out: 0 });
	});

	it('prices 3.7 and 3.6 Flash at the shared introductory rate', () => {
		// Introductory pricing, valid through 2026-12-31. On 2027-01-01 all three
		// rates double ($1.50 / $7.50 / $0.15) — this assertion is what should fail
		// and prompt the update.
		const intro = { in: 0.75, out: 3.75, cacheRead: 0.075, cacheWrite: 0.75 };
		expect(DEFAULT_MODEL_PRICES['gemini-3.7-flash']).toEqual(intro);
		expect(DEFAULT_MODEL_PRICES['gemini-3.6-flash']).toEqual(intro);
	});
});

describe('gemini price lookup by longest prefix', () => {
	it('prefers flash-lite over flash for the more specific model name', () => {
		// flash-lite ($0.10) must not be shadowed by the shorter flash key ($0.30)
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gemini-2.5-flash-lite')).toBe(
			DEFAULT_MODEL_PRICES['gemini-2.5-flash-lite']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gemini-2.5-flash')).toBe(
			DEFAULT_MODEL_PRICES['gemini-2.5-flash']
		);
		// a dated/suffixed pro id still resolves to the gemini-3.1-pro base price
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gemini-3.1-pro-preview')).toBe(
			DEFAULT_MODEL_PRICES['gemini-3.1-pro']
		);
	});
});

describe('resolvePrice exact and prefix matching', () => {
	it('prefers an exact key over a shorter prefix key', () => {
		const prices = { o3: { in: 2, out: 8 }, 'o3-mini': { in: 1, out: 4 } };
		expect(resolvePrice(prices, 'o3')).toBe(prices.o3);
		expect(resolvePrice(prices, 'o3-mini')).toBe(prices['o3-mini']);
		expect(resolvePrice(prices, 'o3-mini-high')).toBe(prices['o3-mini']);
		expect(resolvePrice(prices, 'o3-pro')).toBe(prices.o3);
	});

	it('does not match a key that is only a prefix of the model the other way round', () => {
		expect(resolvePrice({ 'gpt-5.4-mini': { in: 1, out: 1 } }, 'gpt-5.4')).toBeNull();
	});

	it('sees keys added to a fresh map object', () => {
		const first = { 'gpt-4o': { in: 1, out: 1 } };
		expect(resolvePrice(first, 'gpt-4o-mini')).toBe(first['gpt-4o']);
		const second = { ...first, 'gpt-4o-mini': { in: 2, out: 2 } };
		expect(resolvePrice(second, 'gpt-4o-mini')).toBe(second['gpt-4o-mini']);
	});
});

describe('resolvePrice', () => {
	const prices = {
		'gpt-5.4': { in: 2.5, out: 15 },
		'gpt-5.4-mini': { in: 0.75, out: 4.5 },
		'gpt-4o': { in: 2.5, out: 10 }
	};

	it('matches by longest prefix so the more specific key wins', () => {
		expect(resolvePrice(prices, 'gpt-5.4-mini-2026')).toBe(prices['gpt-5.4-mini']);
		expect(resolvePrice(prices, 'gpt-5.4-turbo')).toBe(prices['gpt-5.4']);
	});

	it('is case-insensitive on the model name', () => {
		expect(resolvePrice(prices, 'GPT-4o')).toBe(prices['gpt-4o']);
	});

	it('returns null when no prefix matches', () => {
		expect(resolvePrice(prices, 'claude-opus-4-7')).toBeNull();
	});

	it('prices the token-billed transcribe models but leaves whisper unpriced', () => {
		// gpt-4o-transcribe reports token usage, so it has its own default price —
		// and its longer key wins over the plain gpt-4o entry.
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-4o-transcribe')).toBe(
			DEFAULT_MODEL_PRICES['gpt-4o-transcribe']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-4o-mini-transcribe')).toBe(
			DEFAULT_MODEL_PRICES['gpt-4o-mini-transcribe']
		);
		// whisper-1 is billed per audio-minute, not per token: no default price,
		// so its requests record a null cost.
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'whisper-1')).toBeNull();
	});

	it('prices the token-billed gpt-image models but leaves dall-e unpriced', () => {
		// dated snapshots resolve to their family key, and the longer mini/1.5 keys
		// win over the plain gpt-image-1 entry.
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-image-1-2026-04-23')).toBe(
			DEFAULT_MODEL_PRICES['gpt-image-1']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-image-1-mini')).toBe(
			DEFAULT_MODEL_PRICES['gpt-image-1-mini']
		);
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'gpt-image-1.5')).toBe(
			DEFAULT_MODEL_PRICES['gpt-image-1.5']
		);
		// dall-e is billed per generated image and reports no usage: no default
		// price, so its requests record a null cost.
		expect(resolvePrice(DEFAULT_MODEL_PRICES, 'dall-e-3')).toBeNull();
	});

	it('costs a gpt-image-1 edit from its reported token usage', () => {
		const price = DEFAULT_MODEL_PRICES['gpt-image-1'];
		assert(price);
		// $5/Mtok input, $40/Mtok image output
		expect(costFromPrice(price, 1_000_000, 1_000_000)).toBe(45);
	});
});
