/** Read side of the audit log for the admin UI: the Requests page and its drawer. */
import type { Visibility } from '#lib/permissions.ts';
import { and, desc, eq, getTableColumns, gte, like, notLike, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, project, auditLog, machineToken } from '#lib/server/db/schema.ts';
import { inVisibleAudit } from '#lib/server/visibility.ts';
import { narrowConds, type UsageNarrow } from '#lib/server/usage-queries/predicates.ts';
import { getEffectivePriceMap } from '#lib/server/pricing.ts';
import {
	billedRates,
	costFromPrice,
	resolvePrice,
	type ModelPrice
} from '#lib/server/providers.ts';
import { LONG_CONTEXT_MIN_PROMPT_TOKENS } from '#lib/features/pricing/pricing.ts';
import {
	AUDIT_PAGE_SIZE,
	CHART_FALLBACK_MS,
	LIVE_BATCH_SIZE,
	chartStepMs,
	isUuid,
	timeWindow,
	type RequestsFilter,
	type StatusClass
} from '#lib/features/requests/filter.ts';

/** Status classes as SQL. Denials are their own class even though they carry a 4xx code. */
const STATUS_CONDS: Record<StatusClass, SQL> = {
	denied: sql`${auditLog.status} = 'deny'`,
	'2xx': sql`${auditLog.statusCode} between 200 and 299`,
	'4xx': sql`(${auditLog.statusCode} between 400 and 499 and ${auditLog.status} <> 'deny')`,
	'5xx': sql`(${auditLog.statusCode} >= 500 or ${auditLog.status} = 'error')`
};

/** Escape LIKE wildcards so a search for "50%" or "gpt_4" matches literally. */
function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The filter for a set of audit rows. Rows are restricted to the visible teams
 * (null = all): org-level rows with no team are visible to Org admins only.
 * `narrow` is the scope switcher's selection on top of that. `newerThan` is a row
 * id; it keeps only rows sorted after it, which is how the live poll asks for
 * what arrived since.
 */
function whereFor(
	filter: RequestsFilter,
	visible: Visibility | null,
	narrow: UsageNarrow,
	now: Date,
	newerThan?: string
): SQL | undefined {
	const conditions: SQL[] = [inVisibleAudit(visible), ...narrowConds(narrow)].filter(
		(c): c is SQL => c !== undefined
	);
	if (filter.status) conditions.push(STATUS_CONDS[filter.status]);
	if (filter.kind === 'gateway') conditions.push(like(auditLog.action, 'gateway.%'));
	if (filter.kind === 'admin') conditions.push(notLike(auditLog.action, 'gateway.%'));

	const window = timeWindow(filter, now);
	if (window) {
		conditions.push(sql`${auditLog.createdAt} >= ${window.start.toISOString()}::timestamp`);
		if (filter.from && filter.to) {
			conditions.push(sql`${auditLog.createdAt} <= ${window.end.toISOString()}::timestamp`);
		}
	}
	if (filter.model) conditions.push(eq(auditLog.model, filter.model));
	if (filter.provider) conditions.push(eq(auditLog.provider, filter.provider));
	if (filter.token) conditions.push(sql`${auditLog.tokenId} = ${filter.token}::uuid`);
	if (filter.minCostUsd != null) {
		conditions.push(sql`${auditLog.costUsd} >= ${filter.minCostUsd}`);
	}
	if (filter.minLatencyMs != null) {
		conditions.push(sql`${auditLog.latencyMs} >= ${filter.minLatencyMs}`);
	}
	if (filter.q) {
		const pattern = `%${escapeLike(filter.q)}%`;
		conditions.push(
			sql`concat_ws(' ', ${auditLog.action}, ${auditLog.status}, ${auditLog.model}, ${auditLog.provider}, ${auditLog.detail}, ${auditLog.ip}, ${project.name}, ${environment.name}, ${machineToken.name}) ilike ${pattern}`
		);
	}
	if (filter.cursor) {
		// Keyset on (created_at, id) read from the cursor row itself: a JS Date
		// would drop the microseconds Postgres stores and skip or repeat rows.
		conditions.push(
			sql`(${auditLog.createdAt}, ${auditLog.id}) < (select c.created_at, c.id from audit_log c where c.id = ${filter.cursor})`
		);
	}
	if (newerThan) {
		conditions.push(
			sql`(${auditLog.createdAt}, ${auditLog.id}) > (select c.created_at, c.id from audit_log c where c.id = ${newerThan})`
		);
	}
	return conditions.length ? and(...conditions) : undefined;
}

function selectAudit(where: SQL | undefined, order: 'desc' | 'asc', limit: number) {
	const base = db
		.select({
			id: auditLog.id,
			action: auditLog.action,
			status: auditLog.status,
			provider: auditLog.provider,
			model: auditLog.model,
			statusCode: auditLog.statusCode,
			costUsd: auditLog.costUsd,
			inputTokens: auditLog.inputTokens,
			outputTokens: auditLog.outputTokens,
			providerCachedTokens: auditLog.providerCachedTokens,
			cacheWriteTokens: auditLog.cacheWriteTokens,
			latencyMs: auditLog.latencyMs,
			ip: auditLog.ip,
			detail: auditLog.detail,
			projectName: project.name,
			environmentName: environment.name,
			tokenName: machineToken.name,
			createdAt: auditLog.createdAt
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.leftJoin(environment, eq(environment.id, auditLog.environmentId))
		.leftJoin(machineToken, eq(machineToken.id, auditLog.tokenId))
		.where(where);
	return order === 'desc'
		? base.orderBy(desc(auditLog.createdAt), desc(auditLog.id)).limit(limit)
		: base.orderBy(auditLog.createdAt, auditLog.id).limit(limit);
}

export type AuditRow = Awaited<ReturnType<typeof selectAudit>>[number];

export function listAudit(limit: number, visible: Visibility | null) {
	return selectAudit(inVisibleAudit(visible), 'desc', limit);
}

/**
 * One page of the filtered log, newest first. `nextCursor` is set only when
 * another page exists, found by reading one row past the page.
 */
export async function listAuditPage(
	filter: RequestsFilter,
	visible: Visibility | null,
	limit = AUDIT_PAGE_SIZE,
	narrow: UsageNarrow = {},
	now = new Date()
): Promise<{ entries: AuditRow[]; nextCursor: string | null }> {
	const rows = await selectAudit(whereFor(filter, visible, narrow, now), 'desc', limit + 1);
	const entries = rows.slice(0, limit);
	return {
		entries,
		nextCursor: rows.length > limit ? (entries.at(-1)?.id ?? null) : null
	};
}

/**
 * Rows the live view has not shown yet: everything matching the filter that sorts
 * after `afterId`, newest first. A backlog is cut from the oldest end so the page
 * stays contiguous; the next poll picks up the rest.
 */
export async function listAuditAfter(
	filter: RequestsFilter,
	visible: Visibility | null,
	narrow: UsageNarrow,
	afterId: string,
	now = new Date()
): Promise<AuditRow[]> {
	const rows = await selectAudit(
		whereFor(filter, visible, narrow, now, afterId),
		'asc',
		LIVE_BATCH_SIZE
	);
	return rows.reverse();
}

export interface VolumeBucket {
	/** bucket start, epoch milliseconds */
	t: number;
	requests: number;
	denied: number;
	errors: number;
}

export interface AuditVolume {
	stepMs: number;
	/** the window the chart spans, epoch milliseconds */
	start: number;
	end: number;
	/** every bucket in the window, empty ones included, oldest first */
	buckets: VolumeBucket[];
}

/**
 * Requests per time bucket for the volume chart: one aggregate over the same
 * filter as the list (visibility, scope and every filter), so the bars and the
 * table always agree. With no time bound the chart covers the last 30 days.
 */
export async function getAuditVolume(
	filter: RequestsFilter,
	visible: Visibility | null,
	narrow: UsageNarrow = {},
	now = new Date()
): Promise<AuditVolume> {
	const window = timeWindow(filter, now) ?? {
		start: new Date(now.getTime() - CHART_FALLBACK_MS),
		end: now
	};
	const stepMs = chartStepMs(window.end.getTime() - window.start.getTime());
	const stepSec = stepMs / 1000;
	// created_at is a naive UTC timestamp, so epoch arithmetic on it is timezone-free
	const bucket =
		sql<number>`(floor(extract(epoch from ${auditLog.createdAt}) / ${stepSec}) * ${stepSec})::bigint`.mapWith(
			Number
		);

	const rows = await db
		.select({
			bucket,
			requests: sql<number>`count(*)::int`,
			denied: sql<number>`(count(*) filter (where ${auditLog.status} = 'deny'))::int`,
			errors: sql<number>`(count(*) filter (where ${auditLog.status} <> 'deny' and (${auditLog.status} = 'error' or ${auditLog.statusCode} >= 500)))::int`
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.leftJoin(environment, eq(environment.id, auditLog.environmentId))
		.leftJoin(machineToken, eq(machineToken.id, auditLog.tokenId))
		.where(
			whereFor(
				{
					...filter,
					cursor: undefined,
					range: undefined,
					from: window.start.toISOString(),
					to: window.end.toISOString()
				},
				visible,
				narrow,
				now
			)
		)
		.groupBy(sql`1`);

	const byBucket = new Map(rows.map((r) => [r.bucket, r]));
	const startMs = Math.floor(window.start.getTime() / stepMs) * stepMs;
	const buckets: VolumeBucket[] = [];
	for (let t = startMs; t <= window.end.getTime(); t += stepMs) {
		const r = byBucket.get(t / 1000);
		buckets.push({
			t,
			requests: r?.requests ?? 0,
			denied: r?.denied ?? 0,
			errors: r?.errors ?? 0
		});
	}
	return { stepMs, start: startMs, end: window.end.getTime(), buckets };
}

export interface AuditFacets {
	models: string[];
	providers: string[];
	tokens: { id: string; name: string }[];
}

/**
 * The values the model, provider and token pickers offer: what the visible,
 * scoped gateway traffic used in the last 30 days, so a picker never lists a
 * name the caller could not filter to anyway.
 */
export async function listAuditFacets(
	visible: Visibility | null,
	narrow: UsageNarrow = {},
	now = new Date()
): Promise<AuditFacets> {
	const since = new Date(now.getTime() - CHART_FALLBACK_MS);
	const rows = await db
		.selectDistinct({
			model: auditLog.model,
			provider: auditLog.provider,
			tokenId: auditLog.tokenId,
			tokenName: machineToken.name
		})
		.from(auditLog)
		.leftJoin(machineToken, eq(machineToken.id, auditLog.tokenId))
		.where(
			and(
				like(auditLog.action, 'gateway.%'),
				gte(auditLog.createdAt, since),
				inVisibleAudit(visible),
				...narrowConds(narrow)
			)
		)
		.limit(1000);

	const models = new Set<string>();
	const providers = new Set<string>();
	const tokens = new Map<string, string>();
	for (const r of rows) {
		if (r.model) models.add(r.model);
		if (r.provider) providers.add(r.provider);
		if (r.tokenId && r.tokenName) tokens.set(r.tokenId, r.tokenName);
	}
	return {
		models: [...models].sort((a, b) => a.localeCompare(b)),
		providers: [...providers].sort((a, b) => a.localeCompare(b)),
		tokens: [...tokens]
			.map(([id, name]) => ({ id, name }))
			.sort((a, b) => a.name.localeCompare(b.name))
	};
}

/** One line of the cost calculation: a token class, its count and its rate. */
export interface RateLine {
	key: 'input' | 'cacheRead' | 'cacheWrite' | 'output';
	label: string;
	tokens: number;
	/** USD per 1M tokens */
	rate: number;
	usd: number;
}

export interface RateCard {
	model: string;
	tier: 'standard' | 'long';
	/** the prompt size from which the long-context card applies, if the model has one */
	longContextFromTokens: number | null;
	lines: RateLine[];
	/** the lines summed at today's rate card, which may differ from the stored cost */
	recalculatedUsd: number;
}

/**
 * The rate card a request bills against, with the tokens it was charged for. The
 * tier follows the prompt size exactly as billing does; the input count is split
 * the same way costFromPrice splits it, so the lines add up to the same cost.
 */
function rateCardFor(
	price: ModelPrice,
	model: string,
	row: {
		inputTokens: number | null;
		outputTokens: number | null;
		providerCachedTokens: number | null;
		cacheWriteTokens: number | null;
	}
): RateCard {
	const prompt = row.inputTokens ?? 0;
	const cacheRead = row.providerCachedTokens ?? 0;
	const cacheWrite = row.cacheWriteTokens ?? 0;
	const output = row.outputTokens ?? 0;
	const rates = billedRates(price, prompt);
	const fullInput = Math.max(0, prompt - cacheRead - cacheWrite);
	const line = (key: RateLine['key'], label: string, tokens: number, rate: number): RateLine => ({
		key,
		label,
		tokens,
		rate,
		usd: (tokens * rate) / 1_000_000
	});
	return {
		model,
		tier: rates.tier,
		longContextFromTokens:
			price.longIn != null ? (price.longMinPromptTokens ?? LONG_CONTEXT_MIN_PROMPT_TOKENS) : null,
		lines: [
			line('input', 'Input', fullInput, rates.in),
			line('cacheRead', 'Cache read', cacheRead, rates.cacheRead),
			line('cacheWrite', 'Cache write', cacheWrite, rates.cacheWrite),
			line('output', 'Output', output, rates.out)
		],
		recalculatedUsd: costFromPrice(price, prompt, output, cacheRead, cacheWrite)
	};
}

/**
 * One request in full, for the drawer. Visibility is the only gate: a row the
 * caller may not read comes back as null, the same as a row that does not exist,
 * so the response never confirms that an id is taken. The rate card is computed
 * only for gateway rows that reported tokens and name a priced model.
 */
export async function getAuditEntry(id: string, visible: Visibility | null) {
	if (!isUuid(id)) return null;
	const [row] = await db
		.select({
			...getTableColumns(auditLog),
			projectName: project.name,
			environmentName: environment.name,
			tokenName: machineToken.name,
			logBodies: environment.logBodies
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.leftJoin(environment, eq(environment.id, auditLog.environmentId))
		.leftJoin(machineToken, eq(machineToken.id, auditLog.tokenId))
		.where(and(eq(auditLog.id, id), inVisibleAudit(visible)))
		.limit(1);
	if (!row) return null;

	let rateCard: RateCard | null = null;
	if (row.model && row.inputTokens != null) {
		const price = resolvePrice(await getEffectivePriceMap(), row.model);
		if (price) rateCard = rateCardFor(price, row.model, row);
	}
	return { ...row, rateCard };
}

export type AuditEntry = NonNullable<Awaited<ReturnType<typeof getAuditEntry>>>;
