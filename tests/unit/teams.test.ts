import { describe, expect, it } from 'vitest';
import { normalizeDepartment } from '#lib/server/teams.ts';
import { parseTeamCreate, parseTeamPatch } from '#lib/server/api/team-body.ts';
import { ApiError } from '#lib/server/api/errors.ts';
import { isFilterableDimension, normalizeGroupBy } from '#lib/features/usage/group.ts';

describe('normalizeDepartment', () => {
	it('trims and collapses whitespace so one label means one group', () => {
		expect(normalizeDepartment('  Finance   Ops ')).toBe('Finance Ops');
	});

	it('stores blank or missing as none', () => {
		expect(normalizeDepartment('')).toBeNull();
		expect(normalizeDepartment('   ')).toBeNull();
		expect(normalizeDepartment(null)).toBeNull();
		expect(normalizeDepartment(undefined)).toBeNull();
	});

	it('caps the label at 80 characters', () => {
		expect(normalizeDepartment('x'.repeat(200))).toHaveLength(80);
	});
});

describe('team body: department', () => {
	it('reads it on create and leaves it out when absent', () => {
		expect(parseTeamCreate({ name: 'Platform', department: 'Engineering' }).department).toBe(
			'Engineering'
		);
		expect(parseTeamCreate({ name: 'Platform' }).department).toBeUndefined();
	});

	it('accepts null on patch to clear it', () => {
		expect(parseTeamPatch({ department: null })).toEqual({ department: null });
	});

	it('rejects a non-string', () => {
		expect(() => parseTeamPatch({ department: 42 })).toThrow(ApiError);
	});
});

describe('usage dimensions', () => {
	it('can group and filter by team and department', () => {
		expect(normalizeGroupBy('team')).toBe('team');
		expect(normalizeGroupBy('department')).toBe('department');
		expect(isFilterableDimension('team')).toBe(true);
		expect(isFilterableDimension('department')).toBe(true);
	});
});
