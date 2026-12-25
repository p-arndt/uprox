import { describe, expect, it } from 'vitest';
import { formatDayRange, formatWindow } from '#lib/features/usage/date-range.ts';

// ICU separates range parts with thin/narrow spaces; compare on plain spaces.
const plain = (s: string) => s.replace(/\s/g, ' ');
const NOW = new Date('2026-09-23T14:05:00.000Z');

describe('formatDayRange', () => {
	const days = (from: string, to: string) => plain(formatDayRange(from, to, NOW));

	it('collapses a range inside one month', () => {
		expect(days('2026-01-01', '2026-01-31')).toBe('Jan 1 – 31');
	});

	it('writes the year only when it is not this one', () => {
		expect(days('2025-12-20', '2026-01-05')).toBe('Dec 20, 2025 – Jan 5, 2026');
		expect(days('2025-03-01', '2025-03-04')).toBe('Mar 1 – 4, 2025');
	});

	it('shows a single day once, and the right one in UTC', () => {
		expect(days('2026-03-04', '2026-03-04')).toBe('Mar 4');
	});

	it('falls back to the raw values when malformed', () => {
		expect(days('nope', '2026-01-01')).toBe('nope – 2026-01-01');
	});
});

describe('formatWindow', () => {
	const read = (start: string, end: string) => plain(formatWindow(start, end, NOW));

	it('reads a day-aligned window as its inclusive days', () => {
		expect(read('2026-08-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe('Aug 1 – 31');
		expect(read('2026-09-22T00:00:00.000Z', '2026-09-23T00:00:00.000Z')).toBe('Sep 22');
	});

	it('leaves the time out of a long window that ends within a day', () => {
		expect(read('2026-08-01T00:00:00.000Z', '2026-08-23T14:05:00.000Z')).toBe('Aug 1 – 23');
	});

	it('includes the time of day for a short one', () => {
		expect(read('2026-09-22T00:00:00.000Z', '2026-09-22T14:05:00.000Z')).toBe(
			'Sep 22, 00:00 – 14:05 UTC'
		);
	});

	it('is empty for unparseable input', () => {
		expect(formatWindow('x', 'y')).toBe('');
	});
});
