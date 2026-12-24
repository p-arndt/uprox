import { describe, expect, it } from 'vitest';
import { advancedSummary } from '#lib/features/tokens/token-form.ts';
import { endpointsFrom, expiryFrom } from '#lib/features/tokens/token-input.server.ts';

const formData = (...entries: [string, string][]) => {
	const data = new FormData();
	for (const [key, value] of entries) data.append(key, value);
	return data;
};

describe('expiryFrom', () => {
	it('lets a chosen day count until it ends in UTC', () => {
		expect(expiryFrom(formData(['expires', 'date'], ['expiresOn', '2027-03-01']))).toEqual(
			new Date('2027-03-01T23:59:59.999Z')
		);
	});

	it('refuses a missing or impossible day instead of issuing a token without expiry', () => {
		for (const day of ['', '2027-02-30', 'soon']) {
			expect(() => expiryFrom(formData(['expires', 'date'], ['expiresOn', day]))).toThrow(
				'Choose a date'
			);
		}
	});

	it('leaves the other choices to the token module', () => {
		expect(expiryFrom(formData(['expires', 'never']))).toBeNull();
		expect(expiryFrom(formData(['expires', 'keep']))).toBeUndefined();
	});
});

describe('endpointsFrom', () => {
	it('ignores ticks left over from another choice', () => {
		expect(endpointsFrom(formData(['bundle', 'all'], ['endpoints', 'files']))).toEqual([]);
		expect(endpointsFrom(formData(['bundle', 'custom'], ['endpoints', 'files']))).toEqual([
			'files'
		]);
	});

	it('refuses an empty selection, which would mean every endpoint', () => {
		expect(() => endpointsFrom(formData(['bundle', 'custom']))).toThrow(/at least one endpoint/);
	});

	it('changes nothing when the form has no endpoint choice', () => {
		expect(endpointsFrom(formData())).toBeUndefined();
	});
});

describe('advancedSummary', () => {
	const plain = {
		expires: 'never',
		expiresOn: '',
		bundle: 'all' as const,
		endpoints: [],
		environment: 'production',
		limits: 'No limits of its own'
	};

	it('names every setting that is out of sight', () => {
		expect(advancedSummary(plain)).toBe(
			'Never expires, all endpoints, production, no limits of its own'
		);
		expect(
			advancedSummary({
				...plain,
				expires: 'date',
				expiresOn: '2027-03-01',
				bundle: 'custom',
				endpoints: ['files', 'audio'],
				environment: 'staging',
				limits: '$50 a month'
			})
		).toBe('Expires on Mar 1, 2027, files and audio, staging, $50 a month');
	});
});
