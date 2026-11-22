import { describe, expect, it } from 'vitest';
import {
	attentionItems,
	budgetAttentionItems,
	tokenAttentionItems
} from '#lib/features/overview/attention.ts';
import type { BudgetStatus } from '#lib/features/budget/budget.ts';

const NOW = new Date('2026-11-14T12:00:00Z');
const DAY = 86_400_000;
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);

const status = (over: Partial<BudgetStatus> = {}): BudgetStatus => ({
	projectId: 's1',
	projectName: 'docs-indexer',
	limitLabel: 'standard',
	daily: null,
	monthly: null,
	...over
});

describe('tokenAttentionItems', () => {
	it('warns on a token expiring within a week', () => {
		const [item] = tokenAttentionItems([{ id: 't1', name: 'ci-bot', expiresAt: inDays(5) }], NOW);

		expect(item).toEqual({
			level: 'warn',
			text: 'ci-bot expires in 5 days',
			href: '/app/tokens/t1',
			action: 'Renew token'
		});
	});

	it('is danger within three days', () => {
		const [item] = tokenAttentionItems([{ id: 't1', name: 'ci-bot', expiresAt: inDays(3) }], NOW);

		expect(item!.level).toBe('danger');
	});

	it('rounds a partial day up and uses the singular for one day', () => {
		const [item] = tokenAttentionItems(
			[{ id: 't1', name: 'ci-bot', expiresAt: new Date(NOW.getTime() + 0.5 * DAY) }],
			NOW
		);

		expect(item!.text).toBe('ci-bot expires in 1 day');
	});

	it('ignores tokens beyond the window and already expired ones', () => {
		expect(
			tokenAttentionItems(
				[
					{ id: 'far', name: 'far', expiresAt: inDays(8) },
					{ id: 'gone', name: 'gone', expiresAt: inDays(-1) }
				],
				NOW
			)
		).toEqual([]);
	});
});

describe('budgetAttentionItems', () => {
	it('warns at the threshold and is danger once over the ceiling', () => {
		const items = budgetAttentionItems(
			[
				status({ projectId: 'a', projectName: 'api', monthly: { budgetUsd: 100, spentUsd: 85 } }),
				status({
					projectId: 'b',
					projectName: 'batch',
					monthly: { budgetUsd: 100, spentUsd: 104 }
				}),
				status({ projectId: 'c', projectName: 'idle', monthly: { budgetUsd: 100, spentUsd: 10 } })
			],
			0.8
		);

		expect(items).toEqual([
			{
				level: 'danger',
				text: 'batch is over its monthly budget at 104%',
				href: '/app/projects/b',
				action: 'Review budget'
			},
			{
				level: 'warn',
				text: 'api has used 85% of its monthly budget',
				href: '/app/projects/a',
				action: 'Review budget'
			}
		]);
	});

	it('links the instance ceiling to settings', () => {
		const [item] = budgetAttentionItems(
			[
				status({
					projectId: 'instance',
					projectName: 'Instance ceiling',
					instance: true,
					monthly: { budgetUsd: 200, spentUsd: 170 }
				})
			],
			0.8
		);

		expect(item).toMatchObject({
			level: 'warn',
			text: 'The instance has used 85% of its monthly budget',
			href: '/app/settings'
		});
	});

	it('follows a configured threshold', () => {
		const budgets = [status({ daily: { budgetUsd: 10, spentUsd: 6 } })];

		expect(budgetAttentionItems(budgets, 0.8)).toEqual([]);
		expect(budgetAttentionItems(budgets, 0.5)).toHaveLength(1);
	});
});

describe('attentionItems', () => {
	it('lists danger items before warnings', () => {
		const items = attentionItems({
			now: NOW,
			tokens: [
				{ id: 't1', name: 'soon', expiresAt: inDays(6) },
				{ id: 't2', name: 'urgent', expiresAt: inDays(1) }
			],
			budgets: [status({ monthly: { budgetUsd: 10, spentUsd: 12 } })],
			budgetThreshold: 0.8
		});

		expect(items.map((i) => i.level)).toEqual(['danger', 'danger', 'warn']);
		expect(items.map((i) => i.text)).toContain('docs-indexer is over its monthly budget at 120%');
	});

	it('is empty when nothing needs attention', () => {
		expect(attentionItems({ now: NOW, tokens: [], budgets: [], budgetThreshold: 0.8 })).toEqual([]);
	});
});
