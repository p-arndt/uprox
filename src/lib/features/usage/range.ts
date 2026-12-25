/**
 * Selectable time windows for the usage breakdowns, shared by the page (renders
 * the switcher) and the server (resolves a key to concrete dates). Presets are
 * either rolling windows (last N days/hours, ending now) or fixed UTC calendar
 * buckets (today, yesterday, this/last month, year-to-date). UTC is used
 * throughout so the windows line up with how the gateway and budget enforcement
 * bucket time (see budget.ts).
 */

import { m } from '#lib/paraglide/messages.js';

export type UsageRangeKey =
	'today' | 'yesterday' | 'last-24h' | '7d' | '30d' | 'this-month' | 'last-month' | '90d' | 'ytd';

export interface UsageRangeOption {
	key: UsageRangeKey;
	label: string;
}

/** Order here is the order rendered in the switcher. */
const RANGE_KEYS: readonly UsageRangeKey[] = [
	'today',
	'yesterday',
	'last-24h',
	'7d',
	'30d',
	'90d',
	'this-month',
	'last-month',
	'ytd'
];

/** The presets as the switcher lists them. Labels are looked up per request, never cached. */
export function usageRanges(): UsageRangeOption[] {
	return RANGE_KEYS.map((key) => ({ key, label: rangeName(key) }));
}

export function rangeName(key: UsageRangeKey): string {
	switch (key) {
		case 'today':
			return m.usage_range_today();
		case 'yesterday':
			return m.usage_range_yesterday();
		case 'last-24h':
			return m.usage_range_last_24h();
		case '7d':
			return m.usage_range_7d();
		case '30d':
			return m.usage_range_30d();
		case '90d':
			return m.usage_range_90d();
		case 'this-month':
			return m.usage_range_this_month();
		case 'last-month':
			return m.usage_range_last_month();
		case 'ytd':
			return m.usage_range_ytd();
	}
}

/** The range inside a sentence: "No requests in the last 7 days." */
export function rangePhrase(key: ResolvedRangeKey, customLabel: string): string {
	switch (key) {
		case 'custom':
			return m.usage_phrase_custom({ range: customLabel });
		case 'today':
			return m.usage_phrase_today();
		case 'yesterday':
			return m.usage_phrase_yesterday();
		case 'last-24h':
			return m.usage_phrase_last_24h();
		case '7d':
			return m.usage_phrase_7d();
		case '30d':
			return m.usage_phrase_30d();
		case '90d':
			return m.usage_phrase_90d();
		case 'this-month':
			return m.usage_phrase_this_month();
		case 'last-month':
			return m.usage_phrase_last_month();
		case 'ytd':
			return m.usage_phrase_ytd();
	}
}

export type WiderRange = '7d' | '30d' | '90d';

/** "Show last 7 days": the presets an empty window offers as the way out. */
export function showRangeLabel(key: WiderRange): string {
	if (key === '7d') return m.usage_show_7d();
	if (key === '30d') return m.usage_show_30d();
	return m.usage_show_90d();
}

/**
 * What a rolling window is compared with, in words. "Last 30 days" is compared with "the 30 days
 * before"; other windows name their dates instead, which is what `comparedWith` holds.
 */
export function baselineOf(key: ResolvedRangeKey, comparedWith: string): string {
	switch (key) {
		case 'last-24h':
			return m.usage_baseline_last_24h();
		case '7d':
			return m.usage_baseline_7d();
		case '30d':
			return m.usage_baseline_30d();
		case '90d':
			return m.usage_baseline_90d();
		default:
			return comparedWith;
	}
}

/**
 * Today by default: the usage pages are opened to answer "what is happening
 * right now" far more often than "what did last month total", and a 30-day
 * default buried today's spike in a month of history. Longer windows are one
 * click away in the range picker, and are what the URL carries when shared.
 */
export const DEFAULT_USAGE_RANGE: UsageRangeKey = 'today';

/**
 * The presets an empty window offers as one-click ways out: the next wider
 * windows, so the reader lands on traffic instead of guessing in the picker.
 * Custom ranges count as narrow, since they are usually a few days.
 */
export function widerRanges(current: string): WiderRange[] {
	switch (current) {
		case '7d':
			return ['30d', '90d'];
		case '30d':
		case 'this-month':
		case 'last-month':
			return ['90d'];
		// year-to-date is shorter than 90 days for a quarter of the year, so it
		// is not offered as a widening of either
		case '90d':
		case 'ytd':
			return [];
		default:
			return ['7d', '30d'];
	}
}

/**
 * Resolved-range keys cover the presets above plus `'custom'`, which is driven by
 * explicit `from`/`to` query params rather than a switcher button (so it is
 * deliberately absent from `RANGE_KEYS`).
 */
export type ResolvedRangeKey = UsageRangeKey | 'custom';

export interface ResolvedRange {
	key: ResolvedRangeKey;
	/** inclusive lower bound */
	start: Date;
	/** exclusive upper bound; omitted for windows that run up to "now" */
	end?: Date;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Coerce an arbitrary query value to a known range key, falling back to the default. */
export function normalizeRangeKey(key: string | null | undefined): UsageRangeKey {
	return RANGE_KEYS.find((k) => k === key) ?? DEFAULT_USAGE_RANGE;
}

/** Match `YYYY-MM-DD` and pull out the parts. */
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse a `YYYY-MM-DD` calendar date to the UTC instant at its 00:00, or `null`
 * if the string is missing or malformed. Validates via round-trip so impossible
 * dates ("2026-02-30") are rejected rather than silently rolled over.
 */
function parseUtcDate(value: string | null | undefined): Date | null {
	const m = value?.match(DATE_RE);
	if (!m) return null;
	const [, y, mo, d] = m;
	const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d));
	const dt = new Date(ms);
	// reject rolled-over values (e.g. month 13, day 32) by checking the round trip
	if (dt.getUTCFullYear() !== Number(y) || dt.getUTCMonth() !== Number(mo) - 1) return null;
	return dt;
}

export interface CustomRangeInput {
	from?: string | null;
	to?: string | null;
}

/**
 * Resolve a range key to a concrete `{ start, end? }` window. Rolling windows
 * (last-24h/7d/30d/90d) end at "now" and so omit `end`; calendar buckets carry
 * an exclusive `end`. `Date.UTC` with an out-of-range month rolls the year over,
 * so "last month" works correctly in January.
 *
 * `key === 'custom'` reads the `from`/`to` calendar dates from `custom`: `start`
 * is `from` at 00:00 UTC and `end` is the day *after* `to` at 00:00 UTC, so the
 * whole `to` day is included (the same exclusive-upper convention as "yesterday"
 * and "last month"). Out-of-order dates are swapped; a missing or malformed
 * date falls back to the default preset.
 */
export function resolveUsageRange(
	key: string | null | undefined,
	custom?: CustomRangeInput
): ResolvedRange {
	if (key === 'custom') {
		let start = parseUtcDate(custom?.from);
		let end = parseUtcDate(custom?.to);
		if (start && end) {
			if (start.getTime() > end.getTime()) [start, end] = [end, start];
			return { key: 'custom', start, end: new Date(end.getTime() + DAY_MS) };
		}
		// fall through to the default window when either bound is unusable
	}

	const k = normalizeRangeKey(key);
	const now = new Date();
	const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

	switch (k) {
		case 'today':
			return { key: k, start: new Date(dayStart) };
		case 'yesterday':
			return { key: k, start: new Date(dayStart - DAY_MS), end: new Date(dayStart) };
		case 'last-24h':
			return { key: k, start: new Date(now.getTime() - DAY_MS) };
		case '7d':
			return { key: k, start: new Date(now.getTime() - 7 * DAY_MS) };
		case '90d':
			return { key: k, start: new Date(now.getTime() - 90 * DAY_MS) };
		case 'this-month':
			return { key: k, start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) };
		case 'last-month':
			return {
				key: k,
				start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)),
				end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
			};
		case 'ytd':
			return { key: k, start: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) };
		case '30d':
		default:
			// `key: k`, never a hard-coded '30d': `k` has already been coerced to a
			// valid range key, and writing the literal here meant the returned key
			// silently disagreed with the resolved window whenever the default
			// changed.
			return { key: k, start: new Date(now.getTime() - 30 * DAY_MS) };
	}
}

/**
 * The time-series bucket granularities, coarsest-last. `'auto'` lets the server
 * pick (see `chooseBucket`); the explicit units let an operator force a finer or
 * coarser shape than the default — e.g. hourly across a week, or monthly across a
 * year — subject to a bar-count cap so a wide window can't request thousands of
 * buckets (see `resolveSeriesBucket`).
 */
export type SeriesBucket = 'hour' | 'day' | 'week' | 'month';
export type BucketChoice = 'auto' | SeriesBucket;

export interface BucketOption {
	key: BucketChoice;
	label: string;
}

/** Order here is the order rendered in the granularity switcher. */
export const BUCKET_CHOICES: readonly BucketChoice[] = ['auto', 'hour', 'day', 'week', 'month'];

/** The granularity as the switcher names it. Automatic names the unit it picks, see `intervalLabel`. */
export function bucketName(choice: BucketChoice): string {
	switch (choice) {
		case 'auto':
			return m.usage_interval_automatic();
		case 'hour':
			return m.usage_interval_hour();
		case 'day':
			return m.usage_interval_day();
		case 'week':
			return m.usage_interval_week();
		case 'month':
			return m.usage_interval_month();
	}
}

/** "Automatic (daily)": the automatic interval, saying which unit it has chosen. */
export function automaticIntervalLabel(unit: SeriesBucket): string {
	switch (unit) {
		case 'hour':
			return m.usage_interval_automatic_hour();
		case 'day':
			return m.usage_interval_automatic_day();
		case 'week':
			return m.usage_interval_automatic_week();
		case 'month':
			return m.usage_interval_automatic_month();
	}
}

/** Coerce an arbitrary query value to a known bucket choice, defaulting to auto. */
export function normalizeBucket(value: string | null | undefined): BucketChoice {
	return BUCKET_CHOICES.find((b) => b === value) ?? 'auto';
}

/** Approximate width of one bucket, used only for the bar-count guard below. */
const BUCKET_MS: Record<SeriesBucket, number> = {
	hour: HOUR_MS,
	day: DAY_MS,
	week: 7 * DAY_MS,
	month: 30 * DAY_MS
};

/** Coarsest uncapped fallback order when a finer unit would draw too many bars. */
const COARSER: Record<SeriesBucket, SeriesBucket | null> = {
	hour: 'day',
	day: 'week',
	week: 'month',
	month: null
};

/**
 * Hard ceiling on the number of plotted buckets. A chart with thousands of bars
 * is both unreadable and a heavy `generate_series`; when a requested granularity
 * would exceed this we step to the next coarser unit until it fits.
 */
export const MAX_SERIES_BUCKETS = 750;

/**
 * Pick the time-series bucket granularity for a window when no explicit choice is
 * made: hourly for spans of two days or less (so "today"/"yesterday" and tight
 * custom windows get a useful intraday shape) and daily for everything wider.
 * Open-ended rolling windows measure their span against "now". Kept pure and
 * separate from the SQL so the decision is unit-testable.
 */
export function chooseBucket(range: ResolvedRange): 'hour' | 'day' {
	const span = (range.end ?? new Date()).getTime() - range.start.getTime();
	return span <= 2 * DAY_MS ? 'hour' : 'day';
}

/**
 * Resolve the effective series bucket for a window given the operator's choice.
 * `'auto'` defers to `chooseBucket`; an explicit unit is honoured unless it would
 * draw more than `MAX_SERIES_BUCKETS` bars, in which case it is stepped to the
 * next coarser unit until it fits. Pure and unit-testable.
 */
export function resolveSeriesBucket(
	range: ResolvedRange,
	choice: BucketChoice = 'auto'
): SeriesBucket {
	if (choice === 'auto') return chooseBucket(range);
	const span = (range.end ?? new Date()).getTime() - range.start.getTime();
	let unit: SeriesBucket = choice;
	while (span / BUCKET_MS[unit] > MAX_SERIES_BUCKETS) {
		const next = COARSER[unit];
		if (!next) break;
		unit = next;
	}
	return unit;
}

/** How far back the calendar period before starts. */
const MONTHS_BACK: Partial<Record<ResolvedRangeKey, number>> = {
	'this-month': 1,
	'last-month': 1,
	ytd: 12
};

/**
 * The window `range` is compared with. A calendar period is compared with the one before it,
 * and while it is still running only up to the same day and time: December 1 to 25 against
 * November 1 to 25. All others are compared with the equally long window that ends where they
 * start. The returned range always has an exclusive `end`. Keyed `'custom'` because it is a
 * derived window rather than a preset.
 */
export function shiftRangeBack(range: ResolvedRange): ResolvedRange {
	const { start } = range;
	const end = range.end ?? new Date();
	const months = MONTHS_BACK[range.key];
	if (months) {
		const before = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - months, 1);
		const sameMoment = new Date(end);
		sameMoment.setUTCMonth(sameMoment.getUTCMonth() - months);
		// A shorter month has no 31st; it is then compared as a whole.
		const until = range.end ? start.getTime() : Math.min(sameMoment.getTime(), start.getTime());
		return { key: 'custom', start: new Date(before), end: new Date(until) };
	}
	const span = range.key === 'today' ? DAY_MS : end.getTime() - start.getTime();
	return {
		key: 'custom',
		start: new Date(start.getTime() - span),
		end: range.key === 'today' ? new Date(end.getTime() - DAY_MS) : start
	};
}
