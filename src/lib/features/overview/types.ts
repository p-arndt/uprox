/**
 * The Overview page's data contract. The server module builds one `OverviewData`
 * per request; the bento tiles render it. Everything is plain, serializable data
 * so the load function can return it as is. Amounts are USD numbers, times are
 * ISO strings.
 */

export interface SpendPoint {
	/** UTC day, `YYYY-MM-DD` */
	day: string;
	/** cumulative spend since the start of the month, up to and including this day */
	cumulativeUsd: number;
}

export interface SpendTile {
	/** spend since the 1st of the current UTC month */
	monthToDateUsd: number;
	/** spend over the same number of days at the start of the previous month */
	previousPeriodUsd: number;
	/** cumulative series for each elapsed day of the month */
	series: SpendPoint[];
	/** linear projection of the month-end total from the month-to-date pace */
	forecastUsd: number;
	/** instance monthly budget, or null when unlimited */
	budgetUsd: number | null;
	/** first day of the current month and first day of the next, `YYYY-MM-DD` */
	monthStart: string;
	monthEnd: string;
}

export interface HealthTile {
	requests: number;
	/** share of requests that succeeded, 0..1; null without traffic */
	successRate: number | null;
	p95LatencyMs: number | null;
	/** request counts for the last 14 UTC days, oldest first */
	dailyRequests: number[];
}

export type InsightKind = 'cache-savings' | 'top-spender' | 'model-cost-ratio' | 'spend-change';

export interface Insight {
	kind: InsightKind;
	/** the sentence, with the emphasized parts in `highlights` (substrings of `text`) */
	text: string;
	highlights: string[];
}

export type AttentionLevel = 'warn' | 'danger';

export interface AttentionItem {
	level: AttentionLevel;
	text: string;
	/** where the fix lives */
	href: string;
	action: string;
}

export interface ProjectShare {
	id: string;
	name: string;
	spendUsd: number;
	/** share of month-to-date spend, 0..1 */
	share: number;
}

export interface ModelShare {
	/** the model name, or null for the "other" bucket */
	model: string | null;
	spendUsd: number;
	share: number;
}

export interface RecentRequest {
	id: string;
	at: string;
	status: 'ok' | 'error' | 'denied';
	statusCode: number | null;
	project: string | null;
	model: string | null;
	inputTokens: number;
	outputTokens: number;
	costUsd: number;
	latencyMs: number | null;
}

export interface OverviewData {
	/** false while the instance has never proxied a request: the page shows the setup checklist */
	hasTraffic: boolean;
	spend: SpendTile;
	health: HealthTile;
	insights: Insight[];
	attention: AttentionItem[];
	/** top 4 projects by month-to-date spend */
	topProjects: ProjectShare[];
	/** top 5 models plus at most one "other" bucket */
	modelMix: ModelShare[];
	recent: RecentRequest[];
}
