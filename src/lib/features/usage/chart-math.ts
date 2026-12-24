/**
 * Pure geometry and axis math for the stacked usage chart, so the numbers it draws can be
 * tested without a DOM.
 */
import type { SeriesBucket } from '$lib/features/usage/range';
import { formatCountCompact, formatTokens } from '$lib/format';
import { metricValue, type MetricPoint, type UsageMetric } from './metric';

/** Number of gridline intervals; 4 gives 5 labels including zero. */
export const CHART_TICKS = 4;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Buckets are UTC-aligned server-side, so they're formatted in UTC too —
 * formatting in the viewer's zone would smear the sub-day buckets.
 */
export function bucketLabel(iso: string, unit: SeriesBucket): string {
	const d = new Date(iso);
	const md = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
	if (unit === 'hour') return `${md} ${String(d.getUTCHours()).padStart(2, '0')}:00`;
	if (unit === 'month') return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
	if (unit === 'week') return `Week of ${md}`;
	return md;
}

/**
 * Round a raw axis step up to the nearest "readable" number — 1, 2, 2.5 or 5
 * times a power of ten. Without this the axis reads $6.459 / $4.8443 /
 * $3.2295, which is the peak divided into quarters: technically accurate and
 * useless for estimating a bar's value at a glance.
 */
export function niceStep(raw: number): number {
	if (raw <= 0) return 1;
	const exp = Math.floor(Math.log10(raw));
	const pow = Math.pow(10, exp);
	const f = raw / pow;
	const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
	return nice * pow;
}

/** values[seriesIndex][bucketIndex] for the selected metric. */
export function valueMatrix(
	series: { points: MetricPoint[] }[],
	bucketCount: number,
	metric: UsageMetric
): number[][] {
	return series.map((s) =>
		Array.from({ length: bucketCount }, (_, i) => metricValue(s.points[i], metric))
	);
}

/** Column sums of the value matrix: the height of each bucket's full stack. */
export function bucketTotals(values: number[][], bucketCount: number): number[] {
	return Array.from({ length: bucketCount }, (_, i) =>
		values.reduce((sum, row) => sum + (row[i] ?? 0), 0)
	);
}

export interface AxisScale {
	/** value between adjacent gridlines */
	step: number;
	/** value at the top of the plot area */
	peak: number;
	/** gridline values top-down, every one a whole multiple of the step */
	ticks: number[];
}

/**
 * The tallest stack is rounded up to a whole number of nice steps, so every gridline lands on
 * a round value. Counts never get a step below one.
 */
export function axisScale(totals: number[], metric: UsageMetric): AxisScale {
	const dataMax = Math.max(0, ...totals);
	const raw = niceStep((dataMax > 0 ? dataMax : 1) / CHART_TICKS);
	// half a request does not exist, so a step of 2.5 would print a rounded, wrong label
	const step = metric === 'cost' ? raw : Math.ceil(raw);
	const peak = step * CHART_TICKS;
	const ticks = Array.from({ length: CHART_TICKS + 1 }, (_, i) => (CHART_TICKS - i) * step);
	return { step, peak, ticks };
}

/** Each segment's height as a percentage of the plot area, same shape as the value matrix. */
export function segmentHeights(values: number[][], peak: number): number[][] {
	return values.map((row) => row.map((v) => (v > 0 ? (v / peak) * 100 : 0)));
}

/** Topmost series with a visible segment in a bucket (it gets the rounded cap), or -1. */
export function topSegmentIndex(heights: number[][], bucketIdx: number): number {
	for (let i = heights.length - 1; i >= 0; i--) if ((heights[i]?.[bucketIdx] ?? 0) > 0) return i;
	return -1;
}

/** Label every n-th bucket, so that at most `maxLabels` share the axis. */
export function tickEvery(bucketCount: number, maxLabels = 8): number {
	return Math.max(1, Math.ceil(bucketCount / Math.max(1, maxLabels)));
}

/** Horizontal centre of a bucket as a percentage of the plot width. */
export function bucketCenterPct(bucketIdx: number, bucketCount: number): number {
	return ((bucketIdx + 0.5) / bucketCount) * 100;
}

/**
 * Cost tick text. Ticks are round numbers, so trailing zeroes are dropped and
 * compact notation starts at $1K to keep the axis narrow ($0, $2.5, $2.5K).
 */
export function axisUsd(v: number): string {
	if (v === 0) return '$0';
	if (Math.abs(v) >= 1000) {
		return `$${v.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })}`;
	}
	const decimals = Math.abs(v) < 0.1 ? 3 : Math.abs(v) < 10 ? 2 : 0;
	return `$${Number(v.toFixed(decimals)).toLocaleString('en-US')}`;
}

/**
 * Axis-tick text: the shortest label that still identifies the level, which is
 * why the compact formatters are used rather than the exact headline ones.
 */
export function axisLabel(v: number, metric: UsageMetric): string {
	if (metric === 'cost') return axisUsd(v);
	if (metric === 'requests') return formatCountCompact(v);
	return formatTokens(v);
}

export interface HoverRow {
	key: string;
	label: string;
	color: string;
	value: number;
	/** the series' share of its bucket's total, 0-1 */
	share: number;
}

/**
 * Tooltip rows for one bucket: every series that actually contributed, largest
 * first, so a 12-series stack doesn't produce a wall of zeroes.
 */
export function hoverRows(
	series: { key: string; label: string }[],
	colors: string[],
	values: number[][],
	totals: number[],
	bucketIdx: number
): HoverRow[] {
	const total = totals[bucketIdx] ?? 0;
	return series
		.map((s, i) => {
			const value = values[i]?.[bucketIdx] ?? 0;
			return {
				key: s.key,
				label: s.label,
				color: colors[i] ?? '',
				value,
				share: total > 0 ? value / total : 0
			};
		})
		.filter((r) => r.value > 0)
		.sort((a, b) => b.value - a.value);
}
