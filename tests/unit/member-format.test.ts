import { describe, expect, it } from 'vitest';
import { initials, relativeFromNow } from '../../src/routes/app/members/member-format';

const NOW = Date.parse('2026-11-15T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms);
const ahead = (ms: number) => new Date(NOW + ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('initials', () => {
	it('takes the first letter of the first and last name', () => {
		expect(initials('Grace Hopper')).toBe('GH');
		expect(initials('  ada   king lovelace ')).toBe('AL');
	});

	it('uses a single letter for a single name and ? for none', () => {
		expect(initials('madonna')).toBe('M');
		expect(initials('   ')).toBe('?');
	});
});

describe('relativeFromNow', () => {
	it('says just now inside a minute, either side', () => {
		expect(relativeFromNow(ago(30_000), NOW)).toBe('just now');
		expect(relativeFromNow(ahead(30_000), NOW)).toBe('just now');
	});

	it('counts past times as ago', () => {
		expect(relativeFromNow(ago(5 * MINUTE), NOW)).toBe('5m ago');
		expect(relativeFromNow(ago(3 * HOUR), NOW)).toBe('3h ago');
		expect(relativeFromNow(ago(3 * DAY), NOW)).toBe('3d ago');
	});

	it('counts future times as in', () => {
		expect(relativeFromNow(ahead(5 * MINUTE), NOW)).toBe('in 5m');
		expect(relativeFromNow(ahead(6 * DAY), NOW)).toBe('in 6d');
	});

	it('falls back to the absolute date after 30 days', () => {
		const old = ago(45 * DAY);
		expect(relativeFromNow(old, NOW)).not.toMatch(/ago|in /);
	});

	it('accepts ISO strings', () => {
		expect(relativeFromNow(ago(2 * HOUR).toISOString(), NOW)).toBe('2h ago');
	});
});
