import type { RequestEvent } from '@sveltejs/kit';
import {
	orgUsageByDimension,
	orgUsageSeriesGrouped,
	orgUsageFilterOptions
} from '#lib/server/usage-queries/by-dimension.ts';
import { orgUsageTotals } from '#lib/server/usage-queries/totals.ts';
import { orgUsageSeries } from '#lib/server/usage-queries/series.ts';
import { orgTokenMeters } from '#lib/server/usage-queries/meters.ts';
import { orgTopMovers } from '#lib/server/usage-queries/movers.ts';
import { orgModelEfficiency } from '#lib/server/usage-queries/efficiency.ts';
import { orgPerformance } from '#lib/server/usage-queries/performance.ts';
import { orgUsageRhythm } from '#lib/server/usage-queries/rhythm.ts';
import { lastRequestAt } from '#lib/server/usage-queries/last-request.ts';
import type { DimensionUsageRow, Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';
import {
	USAGE_RANGES,
	resolveUsageRange,
	resolveSeriesBucket,
	normalizeBucket,
	shiftRangeBack,
	type ResolvedRange,
	type SeriesBucket
} from '#lib/features/usage/range.ts';
import {
	USAGE_DIMENSIONS,
	normalizeGroupBy,
	parseFilters,
	type UsageDimension,
	type UsageFilter,
	type UsageFilterOptions
} from '#lib/features/usage/group.ts';
import { MAX_SERIES } from '#lib/features/usage/colors.ts';
import { logError } from '#lib/server/log.ts';
import { readTimeZone } from '#lib/server/time-zone.ts';
import { readUsageWindow, writeUsageWindow } from '#lib/server/usage-window-pref.ts';
import { cacheWindow, usageCache, usageCacheKey } from '#lib/server/usage-cache.ts';
import type { ScopeOpts, UsageScope } from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';

const DAY_MS = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const DEFAULT_DONUT_DIMENSIONS: readonly UsageDimension[] = ['project', 'model', 'provider'];

function allowedDonuts(
	dimensions: readonly UsageDimension[],
	wanted = DEFAULT_DONUT_DIMENSIONS
): UsageDimension[] {
	return wanted.filter((d) => dimensions.includes(d));
}

/** Top-N for the detail table; surfaced so the page can flag truncation. */
const BREAKDOWN_LIMIT = 100;

/**
 * Wraps a promise that is returned un-awaited from a load function, so SvelteKit
 * streams it. It never rejects: a failure is logged and resolves to `empty` with
 * `failed` set, which the panel renders as an inline error.
 */
export function streamed<T>(promise: Promise<T>, empty: T, label: string): Promise<Streamed<T>> {
	return promise.then(
		(value) => ({ value, failed: false }),
		(err: unknown) => {
			logError(`usage: streamed panel "${label}" failed`, err);
			return { value: empty, failed: true };
		}
	);
}

/**
 * The analysis window and view choices a request asks for, resolved against the
 * remembered window cookie (which it also updates) and the allowed dimensions.
 */
function resolveUsageRequest(event: RequestEvent, dimensions: readonly UsageDimension[]) {
	const params = event.url.searchParams;
	// Every window control navigates with an explicit ?range=, so a URL without
	// one is a fresh entry to the page (sidebar, bookmark, new tab) rather than a
	// deliberate choice — that is where the remembered window is restored. An
	// explicit param always wins, so shared links still open what they name.
	const stored = readUsageWindow(event.cookies);
	const fromUrl = params.has('range');
	const range = resolveUsageRange(fromUrl ? params.get('range') : (stored?.range ?? null), {
		from: fromUrl ? params.get('from') : stored?.from,
		to: fromUrl ? params.get('to') : stored?.to
	});
	// Resolve the effective bucket once so the current and previous-period series
	// share an identical granularity (and therefore align bucket-for-bucket).
	const bucket = fromUrl ? normalizeBucket(params.get('bucket')) : (stored?.bucket ?? 'auto');

	// the applied custom window, echoed back (inclusive end) so the picker pre-fills
	const customFrom = range.key === 'custom' ? ymd(range.start) : null;
	const customTo =
		range.key === 'custom' && range.end ? ymd(new Date(range.end.getTime() - DAY_MS)) : null;
	writeUsageWindow(
		event.cookies,
		{ range: range.key, from: customFrom, to: customTo, bucket },
		stored
	);

	// A group-by the caller doesn't allow (a stale URL, a hand-edited param)
	// falls back to the first dimension that IS allowed, rather than 500ing on a
	// dimension the page can't render.
	const requested = normalizeGroupBy(params.get('group'));
	const groupBy = dimensions.includes(requested) ? requested : (dimensions[0] ?? requested);
	// Filters on disallowed dimensions are dropped for the same reason.
	const filters = parseFilters(params.getAll('f')).filter((f) => dimensions.includes(f.dim));

	return {
		range,
		prevRange: shiftRangeBack(range),
		bucket,
		unit: resolveSeriesBucket(range, bucket),
		customFrom,
		customTo,
		groupBy,
		filters,
		// the refresh button's cache bypass
		fresh: params.get('fresh') === '1'
	};
}

/**
 * Runs queries through the in-process cache. Both windows are identified once,
 * up front, so every query in the request agrees on rolling vs closed.
 */
function cachedQueries(opts: {
	visibility: Visibility;
	range: ResolvedRange;
	prevRange: ResolvedRange;
	scope: UsageScope;
	fresh: boolean;
}) {
	const now = Date.now();
	const windows = new Map([
		[opts.range, cacheWindow(opts.range, { now })],
		[opts.prevRange, cacheWindow(opts.prevRange, { now, previousOf: opts.range })]
	]);
	return <T>(
		query: string,
		r: ResolvedRange,
		parts: { dim?: string; filters?: UsageFilter[]; bucket?: string; extra?: unknown },
		load: () => Promise<T>
	): Promise<T> => {
		const window = windows.get(r)!;
		const key = usageCacheKey({
			visibility: opts.visibility,
			query,
			window,
			...opts.scope,
			...parts
		});
		return usageCache.fetch(key, window.ttlMs, load, opts.fresh);
	};
}

/**
 * The breakdown table, the donuts, the filter pickers, the stacked chart's
 * ranking pass and the movers all read the same by-dimension aggregate. Each
 * distinct (window, dimension, filters) is queried once, unlimited, and every
 * consumer slices its own top-N from it; the scope is fixed for this call.
 */
function rankingLoader(
	visibility: Visibility,
	scope: UsageScope,
	cached: ReturnType<typeof cachedQueries>
) {
	const rankings = new Map<string, Promise<DimensionUsageRow[]>>();
	const ranked = (r: ResolvedRange, dim: UsageDimension, f: UsageFilter[]) => {
		const key = JSON.stringify([r.start, r.end ?? null, dim, f]);
		let rows = rankings.get(key);
		if (!rows) {
			rows = cached('byDimension', r, { dim, filters: f }, () =>
				orgUsageByDimension(visibility, r, dim, { ...scope, filters: f })
			);
			// the awaited and the streamed consumers each handle a failure; this
			// keeps the shared promise itself from surfacing as unhandled
			rows.catch(() => {});
			rankings.set(key, rows);
		}
		return rows;
	};
	return ranked;
}

/** The panels about when requests come and how they fare. */
function behaviourPanels(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts & { unit: SeriesBucket },
	timeZone: string,
	cached: ReturnType<typeof cachedQueries>
) {
	const { filters, unit } = opts;
	return {
		rhythm: streamed(
			cached('rhythm', range, { filters, extra: timeZone }, () =>
				orgUsageRhythm(visibility, range, timeZone, opts)
			),
			null,
			'rhythm'
		),
		performance: streamed(
			cached('performance', range, { filters, bucket: unit }, () =>
				orgPerformance(visibility, range, opts)
			),
			null,
			'performance'
		)
	};
}

/** A resolved window as ISO instants; rolling windows end at `now`. */
function windowOf(r: ResolvedRange, now: Date) {
	return { start: r.start.toISOString(), end: (r.end ?? now).toISOString() };
}

/**
 * The latest request in scope, for an empty window's "last request" line. Only
 * an empty window asks: a window with requests already answers the question.
 * A failure degrades to "unknown" rather than failing the page.
 */
function lastRequestOrNull(visibility: Visibility, opts: ScopeOpts): Promise<string | null> {
	return lastRequestAt(visibility, opts).catch((err: unknown) => {
		logError('usage: last-request lookup failed', err);
		return null;
	});
}

/**
 * Builds the entire cost-analysis payload for a page, given the request, what
 * the user may see and an optional scope. Shared by the usage, project-detail and
 * token-detail pages, so all three render the same workbench.
 *
 * `dimensions` is what the caller allows grouping and filtering by. A detail
 * page drops the dimensions its scope collapses to a single row (team and
 * project on a project page), and an installation with one team or project drops
 * that one: a dimension with one value is a label, not an analysis.
 *
 * Only what the first paint needs is awaited (headline totals, the sparkline
 * series, the stacked chart and the breakdown table). Everything else is
 * returned as a promise and streamed in, so the page is usable while the
 * secondary panels are still computing.
 *
 * Query results are cached in process (see usage-cache.ts); `?fresh=1` skips
 * cached values, which is what the refresh button sends.
 */
export async function loadUsageAnalysis(
	event: RequestEvent,
	visibility: Visibility,
	opts: UsageScope & {
		dimensions?: readonly UsageDimension[];
		/** donut panels; disallowed ones are skipped. Defaults to project, model, provider */
		donutDims?: readonly UsageDimension[];
	} = {}
): Promise<UsageAnalysis> {
	const dimensions = opts.dimensions ?? USAGE_DIMENSIONS.map((d) => d.key);
	const donutDims = allowedDonuts(dimensions, opts.donutDims);
	const { teamId, projectId, tokenId } = opts;
	const scope = { teamId, projectId, tokenId };
	const request = resolveUsageRequest(event, dimensions);
	const { range, prevRange, bucket, unit, groupBy, filters } = request;
	const cached = cachedQueries({ visibility, range, prevRange, scope, fresh: request.fresh });

	const ranked = rankingLoader(visibility, scope, cached);
	const timeZone = readTimeZone(event.cookies);

	// First-paint queries are dispatched before the secondary ones, so they are
	// first in line for pooled connections when the pool is contended.
	const firstPaint = Promise.all([
		cached('totals', range, { filters }, () =>
			orgUsageTotals(visibility, range, { ...scope, filters })
		),
		ranked(range, groupBy, filters).then((rows) =>
			cached('seriesGrouped', range, { dim: groupBy, filters, bucket }, () =>
				orgUsageSeriesGrouped(visibility, range, groupBy, {
					...scope,
					unit: bucket,
					filters,
					limit: MAX_SERIES,
					ranked: rows
				})
			)
		),
		ranked(range, groupBy, filters).then((rows) => rows.slice(0, BREAKDOWN_LIMIT)),
		// flat series behind the headline sparklines — same window, same filters
		cached('series', range, { filters, bucket: unit }, () =>
			orgUsageSeries(visibility, range, { ...scope, unit, filters })
		)
	]);

	// Secondary panels: started now so they run alongside the first-paint
	// queries, but returned un-awaited.
	const secondary = {
		// previous equal-length window — powers the headline deltas, which don't
		// include latency. Filters carry over, or the comparison would be against
		// a differently-scoped population.
		prevTotals: streamed(
			cached('prevTotals', prevRange, { filters }, () =>
				orgUsageTotals(visibility, prevRange, { ...scope, filters, latency: false })
			),
			null,
			'prevTotals'
		),
		donuts: streamed(
			Promise.all(
				donutDims.map(async (dim) => ({
					dim,
					rows: (await ranked(range, dim, filters)).slice(0, 25)
				}))
			),
			[],
			'donuts'
		),
		// pickers are deliberately derived from the unfiltered window
		filterOptions: streamed(
			orgUsageFilterOptions(visibility, range, dimensions, {
				...scope,
				loadRanked: (dim) => ranked(range, dim, [])
			}),
			{} as UsageFilterOptions,
			'filterOptions'
		),
		meters: streamed(
			cached('meters', range, { filters }, () =>
				orgTokenMeters(visibility, range, { ...scope, filters })
			),
			null,
			'meters'
		),
		// "what changed" is always measured on the grouping the operator picked,
		// so the answer lines up with the chart directly above it
		movers: streamed(
			Promise.all([ranked(range, groupBy, filters), ranked(prevRange, groupBy, filters)]).then(
				([current, previous]) =>
					orgTopMovers(visibility, range, prevRange, groupBy, {
						...scope,
						filters,
						current,
						previous
					})
			),
			[],
			'movers'
		),
		efficiency: streamed(
			cached('efficiency', range, { filters }, () =>
				orgModelEfficiency(visibility, range, { ...scope, filters })
			),
			[],
			'efficiency'
		),
		...behaviourPanels(visibility, range, { ...scope, filters, unit }, timeZone, cached)
	};

	const [totals, grouped, breakdown, series] = await firstPaint;

	const lastRequest =
		totals.requests > 0 ? null : await lastRequestOrNull(visibility, { ...scope, filters });
	const now = new Date();

	return {
		range: range.key,
		ranges: USAGE_RANGES,
		bucket,
		groupBy,
		filters,
		dimensions,
		breakdownLimit: BREAKDOWN_LIMIT,
		breakdownTruncated: breakdown.length >= BREAKDOWN_LIMIT,
		customFrom: request.customFrom,
		customTo: request.customTo,
		totals,
		grouped,
		breakdown,
		series,
		window: windowOf(range, now),
		prevWindow: windowOf(prevRange, now),
		lastRequestAt: lastRequest,
		...secondary
	};
}
