import { describe, expect, it } from 'vitest';
import { modelRows, parseModelView, visibleModels } from '#lib/features/pricing/catalog.ts';
import {
	parsePriceForm,
	priceFormValues,
	type PriceFormField
} from '#lib/features/pricing/price-form.ts';
import {
	formatRate,
	priceAfterReset,
	priceEntryFor,
	ratesOf
} from '#lib/features/pricing/pricing.ts';
import type { EffectiveModelPrice } from '#lib/server/pricing.ts';
import { costFromPrice, resolvePrice } from '#lib/server/providers.ts';
import { withParams } from '../../src/routes/app/models/url';

function price(model: string, fields: Partial<EffectiveModelPrice> = {}): EffectiveModelPrice {
	return {
		id: null,
		model,
		provider: null,
		inputPerMtok: 2,
		outputPerMtok: 10,
		cacheReadPerMtok: null,
		cacheWritePerMtok: null,
		longInputPerMtok: null,
		longOutputPerMtok: null,
		longCacheReadPerMtok: null,
		longCacheWritePerMtok: null,
		longMinPromptTokens: null,
		source: 'default',
		defaultInputPerMtok: null,
		defaultOutputPerMtok: null,
		defaultCacheReadPerMtok: null,
		defaultCacheWritePerMtok: null,
		defaultLongInputPerMtok: null,
		defaultLongOutputPerMtok: null,
		defaultLongCacheReadPerMtok: null,
		defaultLongCacheWritePerMtok: null,
		defaultLongMinPromptTokens: null,
		maxOutputTokens: null,
		...fields
	};
}

const first = { id: '1', slug: 'openai', label: 'OpenAI', provider: 'openai' };
const second = { id: '2', slug: 'eu', label: 'Azure EU', provider: 'azure' };

describe('priceEntryFor', () => {
	it('finds the entry the cost calculation bills by', () => {
		const names = ['gpt-5', 'gpt-5-mini', 'gpt-5.4', 'o3'];
		const entries = names.map((model, i) => price(model, { inputPerMtok: i }));
		const map = Object.fromEntries(names.map((model, i) => [model, { in: i, out: 0 }]));
		for (const model of ['GPT-5-mini-2026', 'gpt-5.4', 'gpt-5.41', 'gpt-5x', 'claude', 'o']) {
			expect(priceEntryFor(entries, model)?.inputPerMtok ?? null).toBe(
				resolvePrice(map, model)?.in ?? null
			);
		}
	});
});

describe('ratesOf', () => {
	it('shows the same cache fallback the cost calculation uses', () => {
		const rates = ratesOf(price('m', { inputPerMtok: 3 }), 'standard');
		const billed = (read: number, write: number) =>
			costFromPrice({ in: 3, out: 10 }, 1_000_000, 0, read, write);
		expect(rates?.cacheRead).toEqual({ value: billed(1_000_000, 0), auto: true });
		expect(rates?.cacheWrite).toEqual({ value: billed(0, 1_000_000), auto: true });
	});

	it('derives the long card from its own input price', () => {
		const entry = price('m', { longInputPerMtok: 4, cacheReadPerMtok: 1 });
		expect(ratesOf(entry, 'long')).toMatchObject({
			input: 4,
			output: 10,
			cacheRead: { value: 0.4, auto: true }
		});
		expect(ratesOf(price('m'), 'long')).toBeNull();
	});
});

describe('priceAfterReset', () => {
	it('uses the default, then a shorter name, then nothing', () => {
		const own = price('gpt-5-mini', { defaultInputPerMtok: 1, defaultOutputPerMtok: 2 });
		expect(priceAfterReset([own], own)).toEqual({ input: 1, output: 2, from: 'gpt-5-mini' });
		const added = price('gpt-5-mini', { inputPerMtok: 9 });
		expect(priceAfterReset([added, price('gpt-5')], added)?.from).toBe('gpt-5');
		expect(priceAfterReset([added], added)).toBeNull();
	});
});

describe('formatRate', () => {
	it('keeps every stored decimal', () => {
		expect([0.0125, 0.3, 30].map(formatRate)).toEqual(['0.0125', '0.30', '30.00']);
	});
});

describe('modelRows', () => {
	const rows = modelRows(
		[price('gpt-5'), price('claude-x', { provider: 'anthropic' })],
		[first, second],
		{
			'1': ['gpt-5', 'gpt-5-2026'],
			'2': ['gpt-5']
		}
	);

	it('merges connections in gateway order and adds what is only priced', () => {
		expect(rows.map((r) => [r.model, r.servedBy.map((c) => c.slug), r.price?.model])).toEqual([
			['claude-x', [], 'claude-x'],
			['gpt-5', ['openai', 'eu'], 'gpt-5'],
			['gpt-5-2026', ['openai'], 'gpt-5']
		]);
	});

	it('filters by availability, provider and context', () => {
		const names = (query: string) =>
			visibleModels(rows, parseModelView(new URLSearchParams(query))).map((r) => r.model);
		expect(names('')).toEqual(['gpt-5', 'gpt-5-2026']);
		expect(names('show=all&provider=anthropic')).toEqual(['claude-x']);
		expect(names('provider=azure')).toEqual(['gpt-5']);
		expect(names('card=long')).toEqual([]);
	});

	it('keeps unpriced models last in both directions', () => {
		const mixed = modelRows([price('b'), price('c', { inputPerMtok: 5 })], [first], {
			'1': ['a', 'b', 'c']
		});
		const names = (dir: string) =>
			visibleModels(mixed, parseModelView(new URLSearchParams(`sort=input&dir=${dir}`))).map(
				(r) => r.model
			);
		expect(names('asc')).toEqual(['b', 'c', 'a']);
		expect(names('desc')).toEqual(['c', 'b', 'a']);
	});
});

describe('parsePriceForm', () => {
	const parse = (fields: Partial<Record<PriceFormField, string>>) =>
		parsePriceForm((field) => fields[field] ?? '');
	const valid = { model: 'm', inputPerMtok: '2.50', outputPerMtok: '0' };

	it('takes a blank price as missing, not as free', () => {
		expect(parse({ model: 'm', inputPerMtok: ' ' })).toMatchObject({
			ok: false,
			errors: { inputPerMtok: 'Enter the input price', outputPerMtok: 'Enter the output price' }
		});
		expect(parse(valid)).toMatchObject({
			ok: true,
			input: { inputPerMtok: 2.5, outputPerMtok: 0, cacheReadPerMtok: null }
		});
	});

	it('rejects what the column cannot hold or a number is not', () => {
		for (const inputPerMtok of ['2,50', '-1', '1e3', '0.00001', '999999999', 'NaN']) {
			expect(parse({ ...valid, inputPerMtok }).ok).toBe(false);
		}
	});

	it('does not drop long-context values without an input price', () => {
		expect(parse({ ...valid, longOutputPerMtok: '3' })).toMatchObject({
			ok: false,
			errors: { longInputPerMtok: expect.any(String) }
		});
	});

	it('reads token counts with separators', () => {
		expect(parse({ ...valid, maxOutputTokens: '128,000' })).toMatchObject({
			input: { maxOutputTokens: 128_000 }
		});
		expect(parse({ ...valid, maxOutputTokens: '0' }).ok).toBe(false);
	});

	it('accepts a stored price unchanged', () => {
		const stored = price('m', { longInputPerMtok: 4, longMinPromptTokens: 200_001 });
		const values = priceFormValues('m', stored);
		expect(parsePriceForm((field) => values[field])).toMatchObject({
			ok: true,
			input: { inputPerMtok: 2, longInputPerMtok: 4, longMinPromptTokens: 200_001 }
		});
	});
});

describe('withParams', () => {
	it('removes null and keeps an empty value', () => {
		const params = new URLSearchParams('q=a&model=b');
		expect(withParams(params, { model: null, price: '' })).toBe('?q=a&price=');
		expect(withParams(params, { q: null, model: null })).toBe('');
	});
});
