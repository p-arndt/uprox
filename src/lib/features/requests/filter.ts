/**
 * The Requests page filter. It lives in the URL, so the server query, the page
 * and the live poll all read it the same way. Pure, so it can be imported on
 * both sides and tested without a database.
 */

export const STATUS_CLASSES = ['2xx', '4xx', '5xx', 'denied'] as const;
export type StatusClass = (typeof STATUS_CLASSES)[number];

export const AUDIT_KINDS = ['gateway', 'admin'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/** Time presets, in hours back from now. `all` is an explicit "no time bound". */
export const AUDIT_RANGES = { '1h': 1, '24h': 24, '7d': 24 * 7, '30d': 24 * 30 } as const;
export type AuditRange = keyof typeof AUDIT_RANGES;
export type RangeChoice = AuditRange | 'all';

/** Applied when the URL names no window at all, so the log opens on recent traffic. */
export const DEFAULT_RANGE: AuditRange = '24h';

/** The window the volume chart covers when the filter has no time bound. */
export const CHART_FALLBACK_MS = 30 * 24 * 60 * 60 * 1000;

export const AUDIT_PAGE_SIZE = 50;
/** Most rows the live poll returns in one response; the oldest of a backlog go first. */
export const LIVE_BATCH_SIZE = 100;

export interface RequestsFilter {
	q?: string;
	status?: StatusClass;
	kind?: AuditKind;
	range?: RangeChoice;
	/** ISO timestamps bounding a zoomed window; they take precedence over `range` */
	from?: string;
	to?: string;
	model?: string;
	provider?: string;
	/** a machine token id */
	token?: string;
	minCostUsd?: number;
	minLatencyMs?: number;
	/** id of the last row already shown; the next page starts after it */
	cursor?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
	return typeof value === 'string' && UUID.test(value);
}

const oneOf = <T extends string>(options: readonly T[], value: string | null): T | undefined =>
	options.includes(value as T) ? (value as T) : undefined;

/** A non-empty trimmed string, or undefined. */
const text = (value: string | null): string | undefined => value?.trim() || undefined;

/** A finite, non-negative number, or undefined. */
function nonNegative(value: string | null): number | undefined {
	if (value == null || value.trim() === '') return undefined;
	const n = Number(value);
	return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** An ISO timestamp, normalised to the canonical form, or undefined. */
function instant(value: string | null): string | undefined {
	if (!value) return undefined;
	const ms = Date.parse(value);
	return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/**
 * Read the filter from URL search params. Unknown values are dropped rather
 * than rejected: a stale bookmark should still open the log, just unfiltered.
 * With no time bound in the URL the window defaults to DEFAULT_RANGE.
 */
export function parseRequestsFilter(params: URLSearchParams): RequestsFilter {
	const from = instant(params.get('from'));
	const to = instant(params.get('to'));
	const cursor = params.get('cursor');
	const rangeParam = oneOf<RangeChoice>(
		[...(Object.keys(AUDIT_RANGES) as AuditRange[]), 'all'],
		params.get('range')
	);
	const zoomed = Boolean(from && to);
	// A window in the URL (a preset, a zoom or "all") replaces the default; a
	// bare or unreadable one does not.
	const range: RangeChoice | undefined = zoomed
		? undefined
		: (rangeParam ?? (from || to ? undefined : DEFAULT_RANGE));
	return {
		q: text(params.get('q')),
		status: oneOf(STATUS_CLASSES, params.get('status')),
		kind: oneOf(AUDIT_KINDS, params.get('kind')),
		range,
		from: zoomed ? from : undefined,
		to: zoomed ? to : undefined,
		model: text(params.get('model')),
		provider: text(params.get('provider')),
		token: isUuid(params.get('token')) ? (params.get('token') as string) : undefined,
		minCostUsd: nonNegative(params.get('minCost')),
		minLatencyMs: nonNegative(params.get('minLatency')),
		cursor: isUuid(cursor) ? cursor : undefined
	};
}

/**
 * The filter as search params, omitting defaults so URLs stay short. The default
 * window is left out because parsing supplies it again.
 */
export function requestsFilterParams(filter: RequestsFilter): URLSearchParams {
	const params = new URLSearchParams();
	if (filter.q) params.set('q', filter.q);
	if (filter.status) params.set('status', filter.status);
	if (filter.kind) params.set('kind', filter.kind);
	if (filter.from && filter.to) {
		params.set('from', filter.from);
		params.set('to', filter.to);
	} else if (filter.range === 'all') {
		params.set('range', 'all');
	} else if (filter.range && filter.range !== DEFAULT_RANGE) {
		params.set('range', filter.range);
	} else if (!filter.range) {
		// no window at all: say so, or parsing would bring the default back
		params.set('range', 'all');
	}
	if (filter.model) params.set('model', filter.model);
	if (filter.provider) params.set('provider', filter.provider);
	if (filter.token) params.set('token', filter.token);
	if (filter.minCostUsd != null) params.set('minCost', String(filter.minCostUsd));
	if (filter.minLatencyMs != null) params.set('minLatency', String(filter.minLatencyMs));
	if (filter.cursor) params.set('cursor', filter.cursor);
	return params;
}

/** Whether any filter narrows the log beyond the default window. */
export function hasActiveFilters(filter: RequestsFilter): boolean {
	return Boolean(
		filter.q ||
		filter.status ||
		filter.kind ||
		filter.model ||
		filter.provider ||
		filter.token ||
		filter.minCostUsd != null ||
		filter.minLatencyMs != null ||
		(filter.from && filter.to) ||
		(filter.range && filter.range !== DEFAULT_RANGE)
	);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Bucket width for the volume chart, chosen so a window yields roughly 20 to 120
 * bars. Steps are whole minutes, hours or days, so bucket starts align to UTC.
 */
const CHART_STEPS: [maxSpanMs: number, stepMs: number][] = [
	[2 * HOUR, 2 * MINUTE],
	[6 * HOUR, 5 * MINUTE],
	[24 * HOUR, 15 * MINUTE],
	[3 * DAY, HOUR],
	[7 * DAY, 2 * HOUR],
	[30 * DAY, 6 * HOUR],
	[Number.POSITIVE_INFINITY, DAY]
];

export function chartStepMs(spanMs: number): number {
	return (CHART_STEPS.find(([max]) => spanMs <= max) ?? CHART_STEPS.at(-1)!)[1];
}

/**
 * The time window the filter selects, or null when it has no bound ("all time").
 * `now` is injected so the window is stable within one request.
 */
export function timeWindow(filter: RequestsFilter, now: Date): { start: Date; end: Date } | null {
	if (filter.from && filter.to) {
		return { start: new Date(filter.from), end: new Date(filter.to) };
	}
	if (filter.range && filter.range !== 'all') {
		const hours = AUDIT_RANGES[filter.range];
		return { start: new Date(now.getTime() - hours * HOUR), end: now };
	}
	return null;
}
