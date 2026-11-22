/**
 * The "needs attention" items: tokens about to expire and budgets at or past the
 * instance alert threshold. Every item links to the page where the fix lives.
 */
import { budgetWarnings, type BudgetStatus } from '#lib/features/budget/budget.ts';
import type { AttentionItem, AttentionLevel } from '#lib/features/overview/types.ts';

export const EXPIRY_WINDOW_DAYS = 7;
/** a token expiring within this many days is urgent rather than a heads-up */
export const EXPIRY_DANGER_DAYS = 3;

const DAY_MS = 86_400_000;

export interface ExpiringToken {
	id: string;
	name: string;
	expiresAt: Date;
}

export interface AttentionInput {
	now: Date;
	tokens: ExpiringToken[];
	/** project standings plus the instance ceiling, when one is set */
	budgets: BudgetStatus[];
	/** the instance alert threshold as a fraction, e.g. 0.8 */
	budgetThreshold: number;
}

export function attentionItems(input: AttentionInput): AttentionItem[] {
	const items = [
		...tokenAttentionItems(input.tokens, input.now),
		...budgetAttentionItems(input.budgets, input.budgetThreshold)
	];
	// danger first; the sort is stable, so each group keeps its input order
	return items.sort((a, b) => levelRank(b.level) - levelRank(a.level));
}

function levelRank(level: AttentionLevel): number {
	return level === 'danger' ? 1 : 0;
}

export function tokenAttentionItems(tokens: readonly ExpiringToken[], now: Date): AttentionItem[] {
	return tokens.flatMap((token) => {
		const remainingMs = token.expiresAt.getTime() - now.getTime();
		if (remainingMs <= 0 || remainingMs > EXPIRY_WINDOW_DAYS * DAY_MS) return [];
		// round up: a token expiring in 2.5 days reads as "in 3 days", never "in 2"
		const days = Math.ceil(remainingMs / DAY_MS);
		return [
			{
				level: days <= EXPIRY_DANGER_DAYS ? 'danger' : 'warn',
				text: `${token.name} expires in ${days} ${days === 1 ? 'day' : 'days'}`,
				href: `/app/tokens/${token.id}`,
				action: 'Renew token'
			}
		];
	});
}

export function budgetAttentionItems(
	budgets: readonly BudgetStatus[],
	threshold: number
): AttentionItem[] {
	return budgetWarnings([...budgets], threshold).map((w) => {
		const subject =
			w.kind === 'instance'
				? 'The instance'
				: w.kind === 'team'
					? `Team ${w.projectName}`
					: w.projectName;
		const percent = Math.round(w.fraction * 100);
		const text =
			w.level === 'over'
				? `${subject} is over its ${w.window} budget at ${percent}%`
				: `${subject} has used ${percent}% of its ${w.window} budget`;
		return {
			level: w.level === 'over' ? 'danger' : 'warn',
			text,
			href: budgetHref(w),
			action: 'Review budget'
		};
	});
}

/** Where a budget warning links: the instance settings, the team page, or the project. */
function budgetHref(w: { kind: string; projectId: string }): string {
	if (w.kind === 'instance') return '/app/settings';
	if (w.kind === 'team') return `/app/teams/${w.projectId}`;
	return `/app/projects/${w.projectId}`;
}
