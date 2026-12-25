/**
 * Client-facing result shapes of the cost-analysis queries. They live outside
 * `#lib/server` so components and pages can type their props without reaching
 * into server modules; the query modules import (and re-export) them from here.
 */
import type {
	BucketChoice,
	ResolvedRangeKey,
	SeriesBucket,
	UsageRangeOption
} from '#lib/features/usage/range.ts';
import type { UsageDimension, UsageFilter, UsageFilterOptions } from '#lib/features/usage/group.ts';
import type { TokenMeterBreakdown } from './meter-types';

export type { UsageFilterOption, UsageFilterOptions } from '#lib/features/usage/group.ts';

export interface UsageTotals {
	requests: number;
	costUsd: number;
	/** requests the upstream/gateway answered with an error status */
	errors: number;
	/** requests blocked by policy/budget before reaching upstream */
	denied: number;
	/** median upstream latency in ms over the window, or null when unmeasured */
	latencyP50: number | null;
	/** 95th-percentile upstream latency in ms, or null when unmeasured */
	latencyP95: number | null;
	inputTokens: number;
	outputTokens: number;
	savedInputTokens: number;
	cacheReadTokens: number;
	/** subset of input/output tokens attributable to embedding models */
	embeddingInputTokens: number;
	embeddingOutputTokens: number;
}

/** One row of a by-dimension breakdown: a single series' totals over the window. */
export interface DimensionUsageRow {
	/** the raw grouping value — a uuid, a model name, or NULL_VALUE/OTHERS_KEY */
	key: string;
	/** display name; falls back to the key when the joined row is gone */
	label: string;
	/** secondary detail (a model's provider, a token's masked display) */
	hint: string | null;
	costUsd: number;
	requests: number;
	denied: number;
	inputTokens: number;
	outputTokens: number;
	/**
	 * Effective unit price in USD per million tokens, for the dimensions where one
	 * row really is one rate (`line`). Absent elsewhere: a row that mixes input and
	 * output, or several models, has an average rather than a price, and printing
	 * an average in a column headed "$/Mtok" invites it to be checked against a
	 * rate card it was never taken from.
	 */
	ratePerMtok?: number | null;
}

/** The headline figures of one bucket of the chart. */
export interface UsageTrendPoint extends Pick<
	UsageTotals,
	| 'requests'
	| 'costUsd'
	| 'errors'
	| 'denied'
	| 'inputTokens'
	| 'outputTokens'
	| 'cacheReadTokens'
	| 'latencyP50'
	| 'latencyP95'
> {
	/** UTC-aligned bucket start, ISO-8601 with a trailing Z */
	bucket: string;
}

/** One coloured band of the stacked chart: a series and its value per bucket. */
export interface GroupedSeries {
	key: string;
	label: string;
	hint: string | null;
	/** aligned 1:1 with {@link GroupedSeriesResult.buckets} */
	points: { requests: number; denied: number; costUsd: number; tokens: number }[];
	/** window totals, for the legend and tooltip */
	costUsd: number;
	requests: number;
	tokens: number;
}

export interface GroupedSeriesResult {
	unit: SeriesBucket;
	/** UTC-aligned bucket starts, ISO-8601 with a trailing Z */
	buckets: string[];
	series: GroupedSeries[];
	/** true when traffic outside the top-N was folded into the "Others" series */
	hasOthers: boolean;
}

export interface UsageMover {
	key: string;
	label: string;
	currentUsd: number;
	previousUsd: number;
	deltaUsd: number;
	/** null when there's no prior baseline to divide by (a new series) */
	deltaPct: number | null;
	isNew: boolean;
	isGone: boolean;
}

export interface ModelEfficiency {
	model: string;
	provider: string | null;
	requests: number;
	costUsd: number;
	inputTokens: number;
	outputTokens: number;
	/** USD per 1,000 tokens (input + output) — the comparable unit price */
	costPer1kTokens: number;
	costPerRequest: number;
	/** output ÷ input; high means verbose answers, which is where cost lands */
	outputRatio: number | null;
	/** share of input served from the provider's prompt cache */
	cacheReadShare: number;
	latencyP50: number | null;
	latencyP95: number | null;
}

/** The traffic of one hour of the week, summed over the window. */
export interface RhythmCell {
	/** 0 is Monday */
	weekday: number;
	/** 0 to 23 */
	hour: number;
	requests: number;
	costUsd: number;
	tokens: number;
}

export interface UsageRhythm {
	/** IANA name of the zone that weekdays and hours are in */
	timeZone: string;
	/** hours without traffic are left out */
	cells: RhythmCell[];
	/** the most requests that arrived within one minute */
	peakMinute: { at: string; requests: number } | null;
}

export interface UsagePerformance {
	latencyP50: number | null;
	latencyP95: number | null;
	/** of streamed answers */
	firstByteP50: number | null;
	/** output tokens per second of streamed answers, after their first byte */
	tokensPerSecond: number | null;
	/** requests answered from the uprox cache, and what they would have cost */
	cacheHits: number;
	savedUsd: number;
	unit: SeriesBucket;
	points: {
		bucket: string;
		latencyP50: number | null;
		latencyP95: number | null;
		firstByteP50: number | null;
	}[];
	/** requests that failed or were refused, most frequent first */
	problems: { status: string; statusCode: number; requests: number }[];
}

/** One composition ring: a dimension and its top rows. */
export interface UsageDonutPanel {
	dim: UsageDimension;
	rows: DimensionUsageRow[];
}

/**
 * A secondary panel's data, streamed after first paint. A failed query resolves
 * to the panel's empty shape with `failed` set instead of rejecting, so the page
 * can show an inline error rather than an unhandled rejection.
 */
export interface Streamed<T> {
	value: T;
	failed: boolean;
}

export interface UsageWindow {
	start: string;
	end: string;
}

/**
 * The cost-analysis payload shared by the usage, project and token pages. The
 * fields the first paint needs are plain values; the secondary panels arrive
 * as promises that SvelteKit streams in.
 */
export interface UsageAnalysis {
	range: ResolvedRangeKey;
	ranges: readonly UsageRangeOption[];
	bucket: BucketChoice;
	groupBy: UsageDimension;
	filters: UsageFilter[];
	dimensions: readonly UsageDimension[];
	breakdownLimit: number;
	breakdownTruncated: boolean;
	customFrom: string | null;
	customTo: string | null;
	totals: UsageTotals;
	grouped: GroupedSeriesResult;
	breakdown: DimensionUsageRow[];
	/** the resolved window as ISO instants, exclusive end ("now" for rolling windows) */
	window: UsageWindow;
	/** the window the deltas compare against, see shiftRangeBack */
	prevWindow: UsageWindow;
	/**
	 * the latest request in scope and filters, ever — only looked up when the
	 * window is empty, null otherwise or when there has never been one
	 */
	lastRequestAt: string | null;
	/** totals of `prevWindow`; null when the comparison failed */
	prevTotals: Promise<Streamed<UsageTotals | null>>;
	/** the headline figures per bucket of the chart; empty when the query failed */
	trend: Promise<Streamed<UsageTrendPoint[]>>;
	filterOptions: Promise<Streamed<UsageFilterOptions>>;
	donuts: Promise<Streamed<UsageDonutPanel[]>>;
	/** null when the meter breakdown failed */
	meters: Promise<Streamed<TokenMeterBreakdown | null>>;
	movers: Promise<Streamed<UsageMover[]>>;
	efficiency: Promise<Streamed<ModelEfficiency[]>>;
	/** null when the query failed */
	rhythm: Promise<Streamed<UsageRhythm | null>>;
	performance: Promise<Streamed<UsagePerformance | null>>;
}
