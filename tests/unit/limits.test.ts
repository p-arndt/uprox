import { describe, expect, it } from 'vitest';
import { parseLimits, validateLimits } from '#lib/server/limits.ts';

const form = (fields: [string, string][]) => {
	const data = new FormData();
	for (const [k, v] of fields) data.append(k, v);
	return data;
};
const ID = '0b6c1f0e-2f7a-4d8e-9a51-3c2b1d0e9f87';

describe('parseLimits', () => {
	it('tells an absent field from a blank one', () => {
		expect(parseLimits(form([]))).toEqual({});
		expect(
			parseLimits(
				form([
					['dailyBudgetUsd', ' '],
					['requestsPerMinute', ''],
					['allowedModels', '']
				])
			)
		).toEqual({ dailyBudgetUsd: null, requestsPerMinute: null, allowedModels: null });
	});

	it('reads numbers and lists', () => {
		expect(
			parseLimits(
				form([
					['monthlyBudgetUsd', '12.50'],
					['cacheTtlSeconds', '0'],
					['allowedModels', 'gpt-6*, claude-opus-5-6\ngpt-6*'],
					['allowedConnections', ID]
				])
			)
		).toEqual({
			monthlyBudgetUsd: 12.5,
			cacheTtlSeconds: 0,
			allowedModels: ['gpt-6*', 'claude-opus-5-6'],
			allowedConnections: [ID]
		});
	});

	it('keeps "nothing selected" apart from "no restriction"', () => {
		expect(parseLimits(form([['connectionAccess', 'selected']]))).toEqual({
			allowedConnections: []
		});
		expect(
			parseLimits(
				form([
					['connectionAccess', 'all'],
					['allowedConnections', ID]
				])
			)
		).toEqual({ allowedConnections: null });
	});

	it.each([
		['dailyBudgetUsd', '0'],
		['dailyBudgetUsd', '-5'],
		['dailyBudgetUsd', '1e3'],
		['dailyBudgetUsd', '1,50'],
		['monthlyBudgetUsd', 'Infinity'],
		['monthlyBudgetUsd', '100000001'],
		['requestsPerMinute', '0'],
		['requestsPerMinute', '1.5'],
		['requestsPerMinute', '2147483648'],
		['cacheTtlSeconds', '0x10'],
		['allowedModels', 'gpt*mini'],
		['allowedConnections', 'openai']
	])('rejects %s = %s and names the field', (field, value) => {
		expect(() => parseLimits(form([[field, value]]))).toThrow(
			expect.objectContaining({ name: 'InputError', field })
		);
	});
});

it('validateLimits rejects NaN', () => {
	expect(() => validateLimits({ dailyBudgetUsd: Number.NaN })).toThrow(/Daily budget/);
});
