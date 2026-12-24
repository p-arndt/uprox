import { describe, expect, it } from 'vitest';
import {
	attentionRows,
	expiringTokens,
	type AttentionInput
} from '$lib/features/overview/attention';
import { connectedText, currentStep } from '$lib/features/overview/first-run';
import { changePct, monthToDate, resetLabel } from '$lib/features/overview/month';

const NOW = new Date('2026-12-23T12:00:00Z');
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

describe('month to date', () => {
	it('compares with the same days of the month before, across the year', () => {
		const { current, previous } = monthToDate(new Date('2027-01-10T06:00:00Z'));
		expect(current.start).toEqual(new Date('2027-01-01T00:00:00Z'));
		expect(previous).toMatchObject({
			start: new Date('2026-12-01T00:00:00Z'),
			end: new Date('2026-12-10T06:00:00Z')
		});
	});

	it('stops at the end of a shorter month', () => {
		const { current, previous } = monthToDate(new Date('2026-03-31T12:00:00Z'));
		expect(previous.end).toEqual(current.start);
	});

	it('has no change without a month to compare with', () => {
		expect(changePct(5, 0)).toBeNull();
		expect(changePct(5, 10)).toBe(-50);
	});

	it('names the first of the next month as the reset', () => {
		expect(resetLabel('monthly', NOW)).toBe('Jan 1, 00:00 UTC');
	});
});

describe('needs attention', () => {
	const input = (patch: Partial<AttentionInput>): AttentionInput => ({
		budgets: [],
		lastHour: { requests: 0, errors: 0, denied: 0 },
		unpriced: 0,
		expiring: [],
		showTeams: false,
		now: NOW,
		...patch
	});
	const budget = (patch: object) =>
		({
			scope: 'team',
			id: 't1',
			name: 'Core',
			window: 'monthly',
			level: 'over',
			fraction: 1.1,
			spentUsd: 11,
			budgetUsd: 10,
			mayChange: true,
			...patch
		}) as AttentionInput['budgets'][number];

	it('is empty when nothing is wrong', () => {
		expect(attentionRows(input({ lastHour: { requests: 100, errors: 5, denied: 5 } }))).toEqual([]);
	});

	it('ignores failures among too few requests', () => {
		expect(attentionRows(input({ lastHour: { requests: 4, errors: 4, denied: 0 } }))).toEqual([]);
	});

	it('puts what already refuses requests first', () => {
		const rows = attentionRows(
			input({
				budgets: [budget({ id: 'warn', level: 'warn', fraction: 0.85 }), budget({ id: 'over' })],
				lastHour: { requests: 10, errors: 1, denied: 3 },
				unpriced: 1
			})
		);
		expect(rows.map((r) => r.key)).toEqual([
			'budget:team:over',
			'failures',
			'budget:team:warn',
			'unpriced'
		]);
		expect(rows[1]?.link.href).toContain('status=denied');
	});

	it('avoids the word team while there is only one', () => {
		expect(attentionRows(input({ budgets: [budget({})] }))[0]?.text).not.toMatch(/team/i);
	});

	it('mentions only tokens that are in use and expire within a week', () => {
		const token = (name: string, expires: number | null, used: number | null) => ({
			name,
			status: 'active',
			expiresAt: expires === null ? null : inDays(expires),
			lastUsedAt: used === null ? null : inDays(used)
		});
		const tokens = [
			token('later', 6, -1),
			token('soon', 1, -1),
			token('far', 8, -1),
			token('unused', 2, null),
			token('abandoned', 2, -20),
			token('forever', null, -1)
		];
		expect(expiringTokens(tokens, NOW).map((t) => t.name)).toEqual(['soon', 'later']);
	});
});

describe('first run', () => {
	it('goes back to the provider when a token exists without one', () => {
		expect(currentStep({ connection: false, token: true })).toBe(1);
		expect(currentStep({ connection: true, token: false })).toBe(2);
	});

	it('states no model count before it is known', () => {
		expect(connectedText(['OpenAI', 'Ollama'], null)).toBe('OpenAI and 1 more connected');
		expect(connectedText(['OpenAI'], 1)).toBe('OpenAI connected, 1 model');
	});
});
