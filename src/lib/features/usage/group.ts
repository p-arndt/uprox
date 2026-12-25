import { m } from '#lib/paraglide/messages.js';
import { METER_META, type MeterMeta } from '#lib/features/usage/meters.ts';
import type { Text, TextOptions } from '#lib/features/usage/text.ts';

/**
 * The grouping/filtering vocabulary shared by the usage page, its URL, and the
 * server queries — the "Group by" and "Add filter" halves of the cost-analysis
 * toolbar.
 *
 * Client-safe by construction: a dimension is an opaque key here, and only
 * `server/usage-queries/predicates.ts` maps that key onto a real column. Nothing in this module ever
 * reaches SQL, so an attacker-supplied `group=` or `f=` value can at worst fail
 * to match a known key and fall back to the default.
 */

/** The dimensions traffic can be sliced by. Order is the order rendered. */
export const USAGE_DIMENSIONS = [
	{
		key: 'team',
		label: (o?: TextOptions) => m.usage_dim_team({}, o),
		noun: (o?: TextOptions) => m.usage_dim_team_noun({}, o)
	},
	{
		key: 'project',
		label: (o?: TextOptions) => m.usage_dim_project({}, o),
		noun: (o?: TextOptions) => m.usage_dim_project_noun({}, o)
	},
	{
		key: 'model',
		label: (o?: TextOptions) => m.usage_dim_model({}, o),
		noun: (o?: TextOptions) => m.usage_dim_model_noun({}, o)
	},
	{
		key: 'provider',
		label: (o?: TextOptions) => m.usage_dim_provider({}, o),
		noun: (o?: TextOptions) => m.usage_dim_provider_noun({}, o)
	},
	{
		key: 'connection',
		label: (o?: TextOptions) => m.usage_dim_connection({}, o),
		noun: (o?: TextOptions) => m.usage_dim_connection_noun({}, o)
	},
	{
		key: 'token',
		label: (o?: TextOptions) => m.usage_dim_token({}, o),
		noun: (o?: TextOptions) => m.usage_dim_token_noun({}, o)
	},
	{
		key: 'environment',
		label: (o?: TextOptions) => m.usage_dim_environment({}, o),
		noun: (o?: TextOptions) => m.usage_dim_environment_noun({}, o)
	},
	{
		key: 'status',
		label: (o?: TextOptions) => m.usage_dim_status({}, o),
		noun: (o?: TextOptions) => m.usage_dim_status_noun({}, o)
	},
	{
		key: 'tier',
		label: (o?: TextOptions) => m.usage_dim_tier({}, o),
		noun: (o?: TextOptions) => m.usage_dim_tier_noun({}, o)
	},
	{
		key: 'meter',
		label: (o?: TextOptions) => m.usage_dim_meter({}, o),
		noun: (o?: TextOptions) => m.usage_dim_meter_noun({}, o)
	},
	{
		key: 'line',
		label: (o?: TextOptions) => m.usage_dim_line({}, o),
		noun: (o?: TextOptions) => m.usage_dim_line_noun({}, o)
	}
] as const;

export type UsageDimension = (typeof USAGE_DIMENSIONS)[number]['key'];

/**
 * Model is the default slice: it's the dimension that actually explains a bill.
 * Two projects can spend identically and be doing completely different things,
 * whereas a jump in spend almost always traces to which model served the
 * traffic — and it's the one dimension every scope (org, project, token) shares.
 */
export const DEFAULT_GROUP_BY: UsageDimension = 'model';

/**
 * Dimensions that can be *filtered* on, which is a strict subset of those that
 * can be grouped by. `meter` and `line` are groupable but not filterable: a
 * meter is a slice of a request's token counts, not a property of the request,
 * so one row feeds several meters at once and "where meter = output" has no
 * meaning in SQL. Filtering to one model or tier is still available through the
 * `model` / `tier` dimensions, which is the half of a billing line that IS a
 * column.
 */
const DERIVED_DIMENSIONS: readonly UsageDimension[] = ['meter', 'line'];

/**
 * True for a dimension that decomposes a request rather than describing one.
 * Beyond filtering, this is what tells a view that per-request columns are
 * meaningless for the grouping: one request feeds several meters, so "requests
 * per meter" would print a number that cannot be right at any value.
 */
export function isDerivedDimension(dim: UsageDimension): boolean {
	return DERIVED_DIMENSIONS.includes(dim);
}

export const FILTERABLE_DIMENSIONS = USAGE_DIMENSIONS.filter(
	(d) => !DERIVED_DIMENSIONS.includes(d.key)
).map((d) => d.key) as readonly UsageDimension[];

export function isFilterableDimension(value: unknown): value is UsageDimension {
	return isUsageDimension(value) && FILTERABLE_DIMENSIONS.includes(value);
}

const DIMENSION_KEYS = USAGE_DIMENSIONS.map((d) => d.key) as readonly string[];

export function isUsageDimension(value: unknown): value is UsageDimension {
	return typeof value === 'string' && DIMENSION_KEYS.includes(value);
}

/** Coerce an arbitrary query value to a known dimension, else the default. */
export function normalizeGroupBy(value: string | null | undefined): UsageDimension {
	return isUsageDimension(value) ? value : DEFAULT_GROUP_BY;
}

/** The name of one value. Two dimensions store words that are not meant for people. */
export function valueLabel(
	dim: UsageDimension,
	key: string,
	label: string,
	options?: TextOptions
): string {
	if (key === OTHERS_KEY) return m.usage_others({}, options);
	if (dim === 'line') return billingLineLabel(key, options);
	if (dim === 'meter') {
		const meter = (METER_META as Partial<Record<string, MeterMeta>>)[key];
		return meter ? meter.label(options) : label;
	}
	const named =
		dim === 'status'
			? statusName(key, options)
			: dim === 'tier'
				? tierName(key, options)
				: undefined;
	if (named !== undefined) return named;
	// A label that differs from the key is a name from the database.
	if (label !== key) return label;
	return unnamedLabel(dim, key, options);
}

function statusName(key: string, options?: TextOptions): string | undefined {
	if (key === 'ok') return m.usage_status_ok({}, options);
	if (key === 'deny') return m.usage_status_deny({}, options);
	if (key === 'error') return m.usage_status_error({}, options);
	return undefined;
}

function tierName(key: string, options?: TextOptions): string | undefined {
	if (key === 'standard') return m.usage_tier_standard({}, options);
	if (key === 'long') return m.usage_tier_long({}, options);
	return undefined;
}

/** What a row is called when the database gives it no name: its key, or the sentinel's meaning. */
function unnamedLabel(dim: UsageDimension, key: string, options?: TextOptions): string {
	if (dim === 'team') return m.usage_deleted_team({}, options);
	if (dim === 'project') return m.usage_deleted_project({}, options);
	if (dim === 'token') return m.usage_deleted_token({}, options);
	if (dim === 'connection') {
		return key === NULL_VALUE
			? m.usage_unrouted({}, options)
			: m.usage_deleted_connection({}, options);
	}
	if (key !== NULL_VALUE) return key;
	if (dim === 'model') return m.usage_no_model({}, options);
	if (dim === 'provider') return m.usage_unrouted({}, options);
	// a denial, an error or an unpriced model never reached a rate card at all
	if (dim === 'tier') return m.usage_unpriced({}, options);
	return m.usage_unknown({}, options);
}

/** The secondary line of a value. Only a context tier above its threshold has one of its own. */
export function valueHint(
	dim: UsageDimension,
	key: string,
	hint?: string | null,
	options?: TextOptions
): string | null {
	if (dim === 'tier' && key === 'long') return m.usage_tier_long_hint({}, options);
	return hint ?? null;
}

export function dimensionLabel(dim: UsageDimension, options?: TextOptions): string {
	return USAGE_DIMENSIONS.find((d) => d.key === dim)?.label(options) ?? dim;
}

/** The dimension in a sentence: "by model", "Spend per day by model". */
export function dimensionNoun(dim: UsageDimension, options?: TextOptions): string {
	return USAGE_DIMENSIONS.find((d) => d.key === dim)?.noun(options) ?? dim;
}

const FILTER_TEXT: Partial<Record<UsageDimension, { search: Text; empty: Text }>> = {
	team: {
		search: (o) => m.usage_filter_search_team({}, o),
		empty: (o) => m.usage_filter_empty_team({}, o)
	},
	project: {
		search: (o) => m.usage_filter_search_project({}, o),
		empty: (o) => m.usage_filter_empty_project({}, o)
	},
	model: {
		search: (o) => m.usage_filter_search_model({}, o),
		empty: (o) => m.usage_filter_empty_model({}, o)
	},
	provider: {
		search: (o) => m.usage_filter_search_provider({}, o),
		empty: (o) => m.usage_filter_empty_provider({}, o)
	},
	connection: {
		search: (o) => m.usage_filter_search_connection({}, o),
		empty: (o) => m.usage_filter_empty_connection({}, o)
	},
	token: {
		search: (o) => m.usage_filter_search_token({}, o),
		empty: (o) => m.usage_filter_empty_token({}, o)
	},
	environment: {
		search: (o) => m.usage_filter_search_environment({}, o),
		empty: (o) => m.usage_filter_empty_environment({}, o)
	},
	status: {
		search: (o) => m.usage_filter_search_status({}, o),
		empty: (o) => m.usage_filter_empty_status({}, o)
	},
	tier: {
		search: (o) => m.usage_filter_search_tier({}, o),
		empty: (o) => m.usage_filter_empty_tier({}, o)
	}
};

/** Placeholder and empty text of the filter picker for one dimension. */
export function filterText(dim: UsageDimension): { search: Text; empty: Text } | undefined {
	return FILTER_TEXT[dim];
}

function billingLineLabel(key: string, options?: TextOptions): string {
	const [model = NULL_VALUE, tier = NULL_VALUE, meter = ''] = key.split(LINE_KEY_SEP);
	const name = model === NULL_VALUE ? m.usage_no_model({}, options) : model;
	const short = (METER_META as Partial<Record<string, MeterMeta>>)[meter]?.short(options) ?? meter;
	return tier === 'long'
		? m.usage_line_name_long({ model: name, meter: short }, options)
		: m.usage_line_name({ model: name, meter: short }, options);
}

/**
 * One filter clause: a dimension narrowed to a set of values, OR-ed within the
 * dimension and AND-ed across dimensions (the behaviour Azure's filter pills
 * have, and the one people expect — "project A or B, but only model X").
 */
export interface UsageFilter {
	dim: UsageDimension;
	values: string[];
}

/**
 * The sentinel standing in for "the grouping column was NULL" — a request whose
 * connection was never chosen, or one denied before a model was ever resolved.
 * Real ids are uuids and real model names are non-empty, so this can't collide.
 */
export const NULL_VALUE = '__none__';

/** The synthetic series holding everything past the top-N cut. Never filterable. */
export const OTHERS_KEY = '__others__';

/* --------------------------- url  <->  filter list --------------------------- */

/**
 * Filters travel as repeated `f=<dim>:<value>` params — one entry per value, so
 * a value containing a comma or colon survives the round trip untouched (only
 * the FIRST colon separates dimension from value). Repeated params rather than
 * one packed string keeps them readable in the address bar and lets the browser
 * do the escaping.
 */
export function parseFilters(raw: string[]): UsageFilter[] {
	const byDim = new Map<UsageDimension, string[]>();
	for (const entry of raw) {
		const sep = entry.indexOf(':');
		if (sep <= 0) continue;
		const dim = entry.slice(0, sep);
		const value = entry.slice(sep + 1);
		// derived dimensions (meter, line) can't produce a SQL predicate
		if (!isFilterableDimension(dim) || value === '') continue;
		const list = byDim.get(dim) ?? [];
		// de-dupe so a hand-edited URL can't inflate the IN-list
		if (!list.includes(value)) list.push(value);
		byDim.set(dim, list);
	}
	// emit in USAGE_DIMENSIONS order so the pills render stably regardless of
	// the order the params happened to arrive in
	return USAGE_DIMENSIONS.filter((d) => byDim.has(d.key)).map((d) => ({
		dim: d.key,
		values: byDim.get(d.key)!
	}));
}

/** The inverse of {@link parseFilters} — flattens back to `f` param values. */
export function serializeFilters(filters: UsageFilter[]): string[] {
	return filters.flatMap((f) => f.values.map((v) => `${f.dim}:${v}`));
}

/** Add a value to a dimension's clause (creating it if absent), immutably. */
export function addFilterValue(
	filters: UsageFilter[],
	dim: UsageDimension,
	value: string
): UsageFilter[] {
	const existing = filters.find((f) => f.dim === dim);
	if (!existing) return [...filters, { dim, values: [value] }];
	if (existing.values.includes(value)) return filters;
	return filters.map((f) => (f.dim === dim ? { ...f, values: [...f.values, value] } : f));
}

/** Remove a single value, dropping the clause entirely once it empties. */
export function removeFilterValue(
	filters: UsageFilter[],
	dim: UsageDimension,
	value: string
): UsageFilter[] {
	return filters
		.map((f) => (f.dim === dim ? { ...f, values: f.values.filter((v) => v !== value) } : f))
		.filter((f) => f.values.length > 0);
}

export function countFilterValues(filters: UsageFilter[]): number {
	return filters.reduce((n, f) => n + f.values.length, 0);
}

/* ------------------------------ filter options ------------------------------- */

/**
 * A selectable value for a dimension, as offered by the "Add filter" popover.
 * The server derives these from the traffic actually present in the window, so
 * the picker never lists a project that hasn't called the gateway.
 */
export interface UsageFilterOption {
	value: string;
	label: string;
	/** secondary line — e.g. a token's masked display */
	hint?: string | null;
}

export type UsageFilterOptions = Record<UsageDimension, UsageFilterOption[]>;

/* ------------------------------ billing lines -------------------------------- */

/**
 * A billing line is the cross product of the three things that actually decide a
 * rate: which model served the traffic, which rate card it billed against
 * (standard or long context), and which meter the tokens landed in. It is the
 * uprox equivalent of the "Meter" column in a cloud bill - the level at which a
 * figure can be checked against a published price rather than merely admired.
 *
 * Because it is not a column, its identity has to be carried in the series key.
 * The parts are joined with a unit separator: U+001F cannot occur in a model
 * name (they are ASCII identifiers), cannot be typed into a URL by accident,
 * and - the reason it beats a `|` or `:` - cannot collide with the separators
 * that already appear inside provider-qualified model names such as
 * `us.anthropic.claude-x:1`.
 */
const LINE_KEY_SEP = '\u001f';

export interface BillingLineKey {
	/** the model as recorded, or {@link NULL_VALUE} when no model was ever resolved */
	model: string;
	/** 'standard' | 'long', or {@link NULL_VALUE} for traffic that never reached a rate card */
	tier: string;
	/** the meter key - see `meters.ts` for the vocabulary */
	meter: string;
}

export function encodeBillingLineKey(k: BillingLineKey): string {
	return [k.model, k.tier, k.meter].join(LINE_KEY_SEP);
}
