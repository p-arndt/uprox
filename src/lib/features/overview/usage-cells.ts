/** The traffic of the overview, small enough to be cut by model and project in the browser. */
import { NULL_VALUE, OTHERS_KEY } from '#lib/features/usage/group.ts';
import { m } from '#lib/paraglide/messages.js';

export const METRICS = ['Spend', 'Requests', 'Failed'] as const;
export type Metric = (typeof METRICS)[number];

const METRIC_LABELS: Record<Metric, () => string> = {
	Spend: m.overview_metric_spend,
	Requests: m.overview_metric_requests,
	Failed: m.overview_metric_failed
};

export const metricLabel = (metric: Metric): string => METRIC_LABELS[metric]();

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const OVERVIEW_RANGES = [
	{ key: '7d', label: m.overview_range_7_days, points: 28, stepMs: 6 * HOUR_MS },
	{ key: '30d', label: m.overview_range_30_days, points: 30, stepMs: DAY_MS },
	{ key: '90d', label: m.overview_range_90_days, points: 90, stepMs: DAY_MS }
] as const;
export type OverviewRange = (typeof OVERVIEW_RANGES)[number];

export const overviewRange = (key: string | null): OverviewRange =>
	OVERVIEW_RANGES.find((range) => range.key === key) ?? OVERVIEW_RANGES[1];

/** What the bars and the second list are split by; tokens while there is one project only. */
export type Second = 'project' | 'token';

export interface Entry {
	/** the model name, or the id of a project or token */
	key: string;
	label: string;
}

/** The bucket of everything in the period before, which is only compared as a whole. */
export const BEFORE = -1;

export interface Cell {
	bucket: number;
	model: string;
	second: string;
	Spend: number;
	Requests: number;
	/** failed or refused */
	Failed: number;
}

export interface OverviewUsage {
	range: OverviewRange['key'];
	/** start of the first bucket */
	start: string;
	models: Entry[];
	seconds: Entry[];
	cells: Cell[];
}

export interface Selection {
	by: 'model' | 'second';
	key: string;
}

export const isRest = (key: string) => key === OTHERS_KEY || key === NULL_VALUE;

/** The start of the first bucket, so that the last bucket is the one that is running. */
export function windowStart(range: OverviewRange, now: Date): Date {
	const running = Math.floor(now.getTime() / range.stepMs) * range.stepMs;
	return new Date(running - (range.points - 1) * range.stepMs);
}

export const total = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

export const only = (cells: readonly Cell[], selection: Selection | null): readonly Cell[] =>
	selection ? cells.filter((cell) => cell[selection.by] === selection.key) : cells;

export function perBucket(cells: readonly Cell[], metric: Metric, points: number): number[] {
	const sums = Array.from({ length: points }, () => 0);
	for (const cell of cells) if (cell.bucket !== BEFORE) sums[cell.bucket]! += cell[metric];
	return sums;
}

export const before = (cells: readonly Cell[], metric: Metric): number =>
	total(cells.filter((cell) => cell.bucket === BEFORE).map((cell) => cell[metric]));
