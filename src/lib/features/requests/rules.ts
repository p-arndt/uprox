/** The rules that explain a refusal, as the detail panel shows them. */
import type { EffectiveLimits, GatewayResult, LimitSource } from '#lib/server/gateway-client.ts';
import {
	budgetReset,
	startOfUtcDay,
	startOfUtcMonth,
	type BudgetStatus
} from '#lib/features/budget/budget.ts';

export interface BudgetRule {
	source: LimitSource;
	window: 'day' | 'month';
	limitUsd: number;
	/** null when the reader may not see the pool of that level */
	spentUsd: number | null;
	resetsAt: Date;
	usedUp: boolean;
	/** the limits of that level, for readers who may change them */
	href: string | null;
}

export type RequestRules =
	| { kind: 'budget'; result: GatewayResult<BudgetRule[]> }
	| {
			kind: 'access';
			result: GatewayResult<EffectiveLimits>;
			connections: { id: string; label: string }[];
			/** empty = every endpoint; null when the token cannot be read */
			endpoints: string[] | null;
	  }
	| {
			kind: 'rate';
			result: GatewayResult<EffectiveLimits>;
			connections: { id: string; label: string }[];
	  };

/** Joins the budgets the gateway enforces with what was spent; the fullest first. */
export function budgetRules(
	limits: EffectiveLimits,
	statuses: readonly BudgetStatus[],
	hrefOf: (source: LimitSource) => string | null,
	now = new Date()
): BudgetRule[] {
	const share = (rule: BudgetRule) =>
		rule.spentUsd === null ? -1 : rule.limitUsd > 0 ? rule.spentUsd / rule.limitUsd : Infinity;
	return limits.budgets
		.map((budget): BudgetRule => {
			const { source, window, limitUsd } = budget;
			const status = statuses.find(
				(s) => s.scope === source.scope && (s.scope === 'organization' || s.id === source.id)
			);
			const spentUsd = status?.[window === 'day' ? 'daily' : 'monthly']?.spentUsd ?? null;
			return {
				source,
				window,
				limitUsd,
				spentUsd,
				resetsAt: budgetReset(window === 'day' ? 'daily' : 'monthly', now),
				usedUp: spentUsd !== null && spentUsd >= limitUsd,
				href: hrefOf(source)
			};
		})
		.sort((a, b) => share(b) - share(a));
}

/**
 * Until when requests stay refused: the last reset among the budgets that are used up. Null
 * when none is, or when the budget the request met has started over since.
 */
export function blockedUntil(rules: readonly BudgetRule[], refusedAt: Date): Date | null {
	const resets = rules
		.filter((r) => {
			const start = r.window === 'day' ? startOfUtcDay : startOfUtcMonth;
			const current = start(new Date(r.resetsAt.getTime() - 1));
			return r.usedUp && refusedAt >= current;
		})
		.map((r) => r.resetsAt.getTime());
	return resets.length ? new Date(Math.max(...resets)) : null;
}
