import { describe, it, expect } from 'vitest';
import { initialProjectId, projectPickerOptions } from '#lib/features/tokens/token-helpers.ts';

const projects = [
	{ id: 's-billing', name: 'Billing' },
	{ id: 's-default', name: 'Default' }
];

describe('initialProjectId', () => {
	it('preselects the real Default project', () => {
		expect(initialProjectId(projects)).toBe('s-default');
	});

	it('prefers a requested project that exists', () => {
		expect(initialProjectId(projects, 's-billing')).toBe('s-billing');
	});

	it('ignores an unknown requested project', () => {
		expect(initialProjectId(projects, 'gone')).toBe('s-default');
	});

	it('falls back to blank when Default does not exist yet', () => {
		expect(initialProjectId([{ id: 's-billing', name: 'Billing' }])).toBe('');
		expect(initialProjectId([], null)).toBe('');
	});
});

describe('projectPickerOptions', () => {
	it('puts Default first, sorts the rest by name and flags duplicate names', () => {
		const options = projectPickerOptions([
			{ id: 'z', name: 'zeta' },
			{ id: 'a1', name: 'alpha' },
			{ id: 'd', name: 'Default' },
			{ id: 'a2', name: 'Alpha' }
		]);
		expect(options.map((o) => o.id)).toEqual(['d', 'a1', 'a2', 'z']);
		expect(options.filter((o) => o.duplicate).map((o) => o.id)).toEqual(['a1', 'a2']);
	});
});
