/**
 * Pure geometry and axis math for the stacked usage chart, so the numbers it draws can be
 * tested without a DOM.
 */
import type { SeriesBucket } from '#lib/features/usage/range.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { formatCountCompact, formatDuration, formatTokens } from '#lib/format.ts';
import { formatMetric, metricValue, type MetricPoint, type UsageMetric } from './metric';

/** What a time chart can put on its axis: a usage metric, or a duration in milliseconds. */
export type ChartFigure = UsageMetric | 'duration';

export const formatFigure = (v: number, figure: ChartFigure): string =>
	figure === 'duration' ? formatDuration(v) : formatMetric(v, figure);

/** Number of gridline intervals; 4 gives 5 labels including zero. */
export const CHART_TICKS = 4;

/** Buckets are UTC-aligned server-side, so they're formatted in UTC too. */
function monthShort(d: Date): string {
	return new Intl.DateTimeFormat(getLocale(), { month: 'short', timeZone: 'UTC' }).format(d);
}

/**
 * Buckets are UTC-aligned server-side, so they're formatted in UTC too —
 * formatting in the viewer's zone would smear the sub-day buckets.
 */
export function bucketLabel(iso: string, unit: SeriesBucket): string {
	const d = new Date(iso);
	const md = `${monthShort(d)} ${d.getUTCDate()}`;
	if (unit === 'hour') return `${md} ${String(d.getUTCHours()).padStart(2, '0')}:00`;
	if (unit === 'month') return `${monthShort(d)} ${d.getUTCFullYear()}`;
	if (unit === 'week') return m.usage_week_of({ date: md });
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
 * a round value. Of the possible steps the one that leaves the least room above the data wins.
 * Counts never get a step below one.
 */
export function axisScale(totals: number[], metric: ChartFigure): AxisScale {
	const dataMax = Math.max(0, ...totals) || 1;
	const [best] = [CHART_TICKS, CHART_TICKS + 1]
		.map((wanted) => {
			const raw = niceStep(dataMax / wanted);
			// half a request does not exist, so a step of 2.5 would print a rounded, wrong label
			const step = metric === 'cost' ? raw : Math.ceil(raw);
			// 0.3 / 0.1 is a little more than 3
			const count = Math.ceil(dataMax / step - 1e-9);
			return { step, count, peak: step * count };
		})
		.sort((a, b) => a.peak - b.peak);
	const { step, count, peak } = best!;
	return { step, peak, ticks: Array.from({ length: count + 1 }, (_, i) => (count - i) * step) };
}

/** Each segment's height as a percentage of the plot area, same shape as the value matrix. */
export function segmentHeights(values: number[][], peak: number): number[][] {
	return values.map((row) => row.map((v) => (v > 0 ? (v / peak) * 100 : 0)));
}

const pathPoint = (i: number, count: number, height: number) =>
	`${+bucketCenterPct(i, count).toFixed(3)} ${+(100 - height).toFixed(3)}`;

/**
 * An SVG path through heights in percent, in a 100 by 100 box. A null interrupts the line, and
 * a point without neighbours becomes a line of no length, which round caps draw as a dot.
 */
export function linePath(heights: readonly (number | null)[]): string {
	let path = '';
	heights.forEach((height, i) => {
		if (height === null) return;
		const joined = i > 0 && heights[i - 1] !== null;
		path += `${joined ? 'L' : 'M'}${pathPoint(i, heights.length, height)}`;
		if (!joined && (heights[i + 1] ?? null) === null) path += 'h0';
	});
	return path;
}

/** Every series' lower and upper edge in the stack, in the order of the series. */
export function stackEdges(heights: number[][], bucketCount: number) {
	let lower = Array<number>(bucketCount).fill(0);
	return heights.map((row) => {
		const edge = { lower, upper: lower.map((v, i) => v + (row[i] ?? 0)) };
		lower = edge.upper;
		return edge;
	});
}

/** The closed shape between two edges of a stack. */
export function areaPath({ lower, upper }: { lower: number[]; upper: number[] }): string {
	const count = upper.length;
	const points = [
		...upper.map((v, i) => pathPoint(i, count, v)),
		...lower.map((v, i) => pathPoint(i, count, v)).reverse()
	];
	return points.length ? `M${points.join('L')}Z` : '';
}

/** Label every n-th bucket, so that at most `maxLabels` share the axis. */
export function tickEvery(bucketCount: number, maxLabels = 8): number {
	return Math.max(1, Math.ceil(bucketCount / Math.max(1, maxLabels)));
}

/** Horizontal centre of a bucket as a percentage of the plot width. */
export function bucketCenterPct(bucketIdx: number, bucketCount: number): number {
	return ((bucketIdx + 0.5) / bucketCount) * 100;
}

/** The decimals it takes to write a step; cents are always written in full. */
function usdDecimals(step: number): number {
	let decimals = 0;
	while (decimals < 8 && Math.abs(Number(step.toFixed(decimals)) - step) > step * 1e-6) decimals++;
	return decimals === 1 ? 2 : decimals;
}

/**
 * Cost tick text. All ticks of an axis have the decimals of its step, so they line up, and
 * compact notation starts at $1K to keep the axis narrow ($0, $2.50, $2.5K).
 */
function axisUsd(v: number, step: number): string {
	if (v === 0) return '$0';
	if (Math.abs(v) >= 1000) {
		return `$${v.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })}`;
	}
	return `$${v.toFixed(usdDecimals(step))}`;
}

/**
 * Axis-tick text: the shortest label that still identifies the level, which is
 * why the compact formatters are used rather than the exact headline ones.
 */
export function axisLabel(v: number, metric: ChartFigure, step = v): string {
	if (metric === 'cost') return axisUsd(v, step);
	// Ticks are round numbers, so "30s" says as much as "30.00s".
	if (metric === 'duration') {
		return v === 0 ? '0' : v < 1000 ? `${v}ms` : `${Number((v / 1000).toFixed(2))}s`;
	}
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
