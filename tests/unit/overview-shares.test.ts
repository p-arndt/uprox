import { describe, expect, it } from 'vitest';
import { modelShares, projectShares, topShares } from '#lib/features/overview/shares.ts';

describe('topShares', () => {
	const items = [
		{ name: 'a', usd: 10 },
		{ name: 'b', usd: 40 },
		{ name: 'c', usd: 0 },
		{ name: 'd', usd: 5 }
	];

	it('ranks by spend and drops rows without spend', () => {
		const rows = topShares(items, (i) => i.usd, { limit: 5, total: 55, other: false });

		expect(rows.map((r) => r.item?.name)).toEqual(['b', 'a', 'd']);
	});

	it('folds the remainder into one other bucket', () => {
		const rows = topShares(items, (i) => i.usd, { limit: 1, total: 55, other: true });

		expect(rows).toHaveLength(2);
		expect(rows[0]!.item?.name).toBe('b');
		expect(rows[1]).toMatchObject({ item: null, spendUsd: 15 });
		expect(rows[1]!.share).toBeCloseTo(15 / 55);
	});

	it('adds no other bucket when everything fits', () => {
		const rows = topShares(items, (i) => i.usd, { limit: 3, total: 55, other: true });

		expect(rows.some((r) => r.item === null)).toBe(false);
	});

	it('reports zero shares against a zero total', () => {
		const rows = topShares(items, (i) => i.usd, { limit: 5, total: 0, other: false });

		expect(rows.every((r) => r.share === 0)).toBe(true);
	});
});

describe('projectShares', () => {
	it('returns the top projects with their share, skipping deleted-project traffic', () => {
		const shares = projectShares(
			[
				{ projectId: 's1', projectName: 'api', costUsd: 30 },
				{ projectId: null, projectName: null, costUsd: 50 },
				{ projectId: 's2', projectName: null, costUsd: 10 }
			],
			100
		);

		expect(shares).toEqual([
			{ id: 's1', name: 'api', spendUsd: 30, share: 0.3 },
			{ id: 's2', name: 'Deleted project', spendUsd: 10, share: 0.1 }
		]);
	});

	it('caps the list at four projects and has no other bucket', () => {
		const rows = Array.from({ length: 6 }, (_, i) => ({
			projectId: `s${i}`,
			projectName: `svc${i}`,
			costUsd: 6 - i
		}));

		expect(projectShares(rows, 21)).toHaveLength(4);
	});
});

describe('modelShares', () => {
	it('returns at most five models plus an other bucket', () => {
		const rows = Array.from({ length: 7 }, (_, i) => ({ model: `m${i}`, costUsd: 7 - i }));
		const mix = modelShares(rows, 28);

		expect(mix).toHaveLength(6);
		expect(mix.slice(0, 5).map((m) => m.model)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
		expect(mix[5]).toEqual({ model: null, spendUsd: 2 + 1, share: 3 / 28 });
	});
});
