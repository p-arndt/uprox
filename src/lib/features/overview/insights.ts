/**
 * Plain-language sentences about this month's spend. Each sentence is built only
 * from numbers the overview already loads, and is skipped when its inputs carry
 * no signal. `highlights` are the exact substrings of `text` to emphasize.
 */
import { formatUsd } from '#lib/format.ts';
import { isEmbeddingModel } from '#lib/models.ts';
import type { Insight } from '#lib/features/overview/types.ts';

/** The most sentences the insights tile shows. */
export const MAX_INSIGHTS = 3;

export interface InsightInput {
	monthToDateUsd: number;
	previousPeriodUsd: number;
	/** cache hits this month, valued at the original upstream cost */
	cacheSavedUsd: number;
	/** the top project by month-to-date spend, or null when nothing was spent */
	topProject: { name: string; spendUsd: number } | null;
	models: { model: string; requests: number; costUsd: number }[];
}

export function buildInsights(input: InsightInput): Insight[] {
	const candidates = [
		cacheSavingsInsight(input.cacheSavedUsd),
		topSpenderInsight(input.topProject, input.monthToDateUsd),
		modelCostRatioInsight(input.models),
		spendChangeInsight(input.monthToDateUsd, input.previousPeriodUsd)
	];
	return candidates.flatMap((c) => (c ? [c] : [])).slice(0, MAX_INSIGHTS);
}

function cacheSavingsInsight(savedUsd: number): Insight | null {
	if (savedUsd <= 0) return null;
	const amount = formatUsd(savedUsd);
	return {
		kind: 'cache-savings',
		text: `Caching saved you ${amount} this month`,
		highlights: [amount]
	};
}

function topSpenderInsight(
	top: InsightInput['topProject'],
	monthToDateUsd: number
): Insight | null {
	if (!top || top.spendUsd <= 0 || monthToDateUsd <= 0) return null;
	const share = `${Math.round((top.spendUsd / monthToDateUsd) * 100)}%`;
	return {
		kind: 'top-spender',
		text: `${top.name} drove ${share} of spend`,
		highlights: [top.name, share]
	};
}

/**
 * Cost per request of the most against the least expensive model. Models that
 * cost nothing per request (cache-only or unpriced) are excluded, since the ratio
 * against zero says nothing useful. Embedding models are excluded too: a chat
 * request and an embedding call do different work, so their ratio runs into the
 * tens of thousands and reads as noise rather than a choice worth reconsidering.
 */
function modelCostRatioInsight(models: InsightInput['models']): Insight | null {
	const perRequest = models
		.filter((m) => m.requests > 0 && m.costUsd > 0 && !isEmbeddingModel(m.model))
		.map((m) => ({ model: m.model, cost: m.costUsd / m.requests }));
	if (perRequest.length < 2) return null;

	const sorted = perRequest.sort((a, b) => b.cost - a.cost);
	const expensive = sorted[0]!;
	const cheap = sorted[sorted.length - 1]!;
	const ratio = expensive.cost / cheap.cost;
	if (ratio < 2) return null;

	const factor = `${formatRatio(ratio)}×`;
	return {
		kind: 'model-cost-ratio',
		text: `${expensive.model} costs ${factor} more per request than ${cheap.model}`,
		highlights: [factor]
	};
}

/** Whole numbers from 10 up, one decimal below: 8×, 2.5×. */
function formatRatio(ratio: number): string {
	return ratio >= 10 ? String(Math.round(ratio)) : String(Math.round(ratio * 10) / 10);
}

function spendChangeInsight(monthToDateUsd: number, previousPeriodUsd: number): Insight | null {
	if (previousPeriodUsd <= 0 || monthToDateUsd <= 0) return null;
	const change = Math.round(((monthToDateUsd - previousPeriodUsd) / previousPeriodUsd) * 100);
	if (change === 0) return null;
	const direction = change > 0 ? 'up' : 'down';
	const percent = `${Math.abs(change)}%`;
	return {
		kind: 'spend-change',
		text: `Spend is ${direction} ${percent} vs the same days last month`,
		highlights: [percent]
	};
}
