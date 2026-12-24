import { describe, expect, it } from 'vitest';
import {
	bundleForEndpoints,
	ENDPOINT_BUNDLES,
	endpointBadges,
	endpointLabel,
	endpointSelectionError,
	normalizeEndpoints
} from '#lib/scopes.ts';

describe('bundleForEndpoints', () => {
	it('maps the empty list to all endpoints', () => {
		expect(bundleForEndpoints([])).toBe('all');
	});

	it('finds every bundle regardless of order', () => {
		for (const b of ENDPOINT_BUNDLES) {
			expect(bundleForEndpoints([...b.endpoints].reverse())).toBe(b.id);
		}
	});

	it('treats anything else, unknown ids included, as custom', () => {
		expect(bundleForEndpoints(['generate'])).toBe('custom');
		expect(bundleForEndpoints(['embeddings', 'models', 'legacy'])).toBe('custom');
	});
});

it('normalizes to known ids in canonical order', () => {
	expect(normalizeEndpoints(['models', 'bogus', 'generate', 'generate'])).toEqual([
		'generate',
		'models'
	]);
});

it('labels a bundle by its name and other lists one by one', () => {
	expect(endpointBadges([])).toEqual(['All endpoints']);
	expect(endpointBadges(['images', 'files'])).toEqual(['Images', 'Files']);
	expect(endpointLabel('legacy')).toBe('legacy');
});

it('rejects "only selected" with nothing ticked', () => {
	expect(endpointSelectionError('selected', [])).toMatch(/at least one/);
	expect(endpointSelectionError('all', [])).toBeUndefined();
	expect(endpointSelectionError('selected', ['images'])).toBeUndefined();
});
