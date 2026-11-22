/**
 * The periodic checks that notice conditions no request reports: tokens about to
 * expire or going unused, upstream providers rejecting credentials, and traffic
 * spikes. Every replica runs the timer, but a Postgres advisory lock taken inside
 * a transaction lets only one of them do the detection on each tick. The lock is
 * released at commit, so a crashed replica never holds it.
 */
import { and, eq, gt, gte, inArray, isNotNull, isNull, like, lt, lte, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken, project } from '#lib/server/db/schema.ts';
import { emitNotification, type NotificationDraft } from '#lib/server/notifications/emit.ts';

/** Distinct from the migration lock key (see hooks.server.ts). Every replica must agree on it. */
export const SWEEP_LOCK_KEY = '7315220461190428';
export const SWEEP_INTERVAL_MS = 60_000;
/** traffic spikes are costlier (a 7-day baseline per project), so they run every fifth tick */
const SPIKE_EVERY_TICKS = 5;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const EXPIRY_HORIZON_DAYS = 7;
export const UNUSED_AFTER_DAYS = 30;
export const AUTH_BURST_MIN = 5;
export const AUTH_BURST_WINDOW_MS = 5 * MINUTE_MS;
export const SPIKE_WINDOW_MS = 15 * MINUTE_MS;
export const SPIKE_MIN_REQUESTS = 20;
export const ERROR_RATE_LIMIT = 0.2;
export const LATENCY_FACTOR = 2;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** drizzle's raw execute returns the row array on postgres-js and `{ rows }` on PGlite. */
function rowsOf<T>(result: unknown): T[] {
	if (Array.isArray(result)) return result as T[];
	return (result as { rows: T[] }).rows;
}

async function expiringTokens(tx: Tx, now: Date): Promise<NotificationDraft[]> {
	const horizon = new Date(now.getTime() + EXPIRY_HORIZON_DAYS * DAY_MS);
	const rows = await tx
		.select({
			id: machineToken.id,
			name: machineToken.name,
			expiresAt: machineToken.expiresAt,
			createdBy: machineToken.createdByUserId,
			projectId: machineToken.projectId,
			environmentId: machineToken.environmentId,
			projectName: project.name,
			teamId: project.teamId,
			ownerUserId: project.ownerUserId
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(
				isNull(machineToken.revokedAt),
				isNotNull(machineToken.expiresAt),
				gt(machineToken.expiresAt, now),
				lte(machineToken.expiresAt, horizon)
			)
		);
	return rows.flatMap((row) => {
		if (!row.expiresAt) return [];
		const days = Math.ceil((row.expiresAt.getTime() - now.getTime()) / DAY_MS);
		const level = days <= 3 ? 'danger' : 'warn';
		return [
			{
				kind: 'token.expiring',
				level,
				title: `${row.name} expires in ${days} ${days === 1 ? 'day' : 'days'}`,
				body: `Project ${row.projectName}. Renew it before it stops working.`,
				href: `/app/tokens/${row.id}`,
				teamId: row.teamId,
				projectId: row.projectId,
				environmentId: row.environmentId,
				tokenId: row.id,
				subjectUserId: row.ownerUserId ?? row.createdBy,
				// one event per level: a token first reported at 7 days again at 3 days
				dedupeKey: `token.expiring:${row.id}:${row.expiresAt.toISOString()}:${level}`
			} satisfies NotificationDraft
		];
	});
}

async function unusedTokens(tx: Tx, now: Date): Promise<NotificationDraft[]> {
	const cutoff = new Date(now.getTime() - UNUSED_AFTER_DAYS * DAY_MS);
	const rows = await tx
		.select({
			id: machineToken.id,
			name: machineToken.name,
			createdBy: machineToken.createdByUserId,
			projectId: machineToken.projectId,
			environmentId: machineToken.environmentId,
			projectName: project.name,
			teamId: project.teamId,
			ownerUserId: project.ownerUserId
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(
				isNull(machineToken.revokedAt),
				or(isNull(machineToken.expiresAt), gt(machineToken.expiresAt, now)),
				or(
					lt(machineToken.lastUsedAt, cutoff),
					and(isNull(machineToken.lastUsedAt), lt(machineToken.createdAt, cutoff))
				)
			)
		);
	// monthly key: a token that stays unused is reported again once a month, not every sweep
	const month = now.toISOString().slice(0, 7);
	return rows.map((row) => ({
		kind: 'token.unused',
		level: 'warn',
		title: `${row.name} has not been used for ${UNUSED_AFTER_DAYS} days`,
		body: `Project ${row.projectName}. Revoke it if nothing still needs it.`,
		href: `/app/tokens/${row.id}`,
		teamId: row.teamId,
		projectId: row.projectId,
		environmentId: row.environmentId,
		tokenId: row.id,
		subjectUserId: row.ownerUserId ?? row.createdBy,
		dedupeKey: `token.unused:${row.id}:${month}`
	}));
}

async function providerAuthBursts(tx: Tx, now: Date): Promise<NotificationDraft[]> {
	const since = new Date(now.getTime() - AUTH_BURST_WINDOW_MS);
	const rows = await tx
		.select({
			provider: auditLog.provider,
			failures: sql<number>`count(*)::int`
		})
		.from(auditLog)
		.where(
			and(
				like(auditLog.action, 'gateway.%'),
				eq(auditLog.status, 'error'),
				inArray(auditLog.statusCode, [401, 403]),
				isNotNull(auditLog.provider),
				gte(auditLog.createdAt, since)
			)
		)
		.groupBy(auditLog.provider)
		.having(sql`count(*) >= ${AUTH_BURST_MIN}`);
	// hourly key: a sustained failure reports once an hour, not every minute
	const hour = now.toISOString().slice(0, 13);
	return rows.flatMap((row) =>
		row.provider
			? [
					{
						kind: 'provider.auth_errors',
						level: 'danger',
						title: `${row.provider} rejected ${row.failures} requests in 5 minutes`,
						body: 'The upstream answered 401 or 403. Check the provider key and its endpoint.',
						href: '/app/providers',
						dedupeKey: `provider.auth_errors:${row.provider}:${hour}`
					} satisfies NotificationDraft
				]
			: []
	);
}

interface SpikeRow {
	project_id: string;
	name: string;
	team_id: string | null;
	requests: number;
	errors: number;
	p95: number | string | null;
	baseline: number | string | null;
}

async function trafficSpikes(tx: Tx, now: Date): Promise<NotificationDraft[]> {
	const recentSince = new Date(now.getTime() - SPIKE_WINDOW_MS);
	const weekSince = new Date(now.getTime() - 7 * DAY_MS);
	// raw sql: dates go in as ISO strings cast to timestamp (see usage-queries/predicates.ts)
	// one round trip: the recent window per project, and the 7-day p95 of the same
	// projects, which excludes the recent window so a spike does not raise its own bar
	const rows = rowsOf<SpikeRow>(
		await tx.execute(sql`
			with recent as (
				select a.project_id,
					count(*)::int as requests,
					count(*) filter (where a.status = 'error')::int as errors,
					percentile_cont(0.95) within group (order by a.latency_ms) as p95
				from audit_log a
				where a.action like 'gateway.%'
					and a.project_id is not null
					and a.created_at > ${recentSince.toISOString()}::timestamp
				group by a.project_id
				having count(*) >= ${SPIKE_MIN_REQUESTS}
			), baseline as (
				select a.project_id,
					percentile_cont(0.95) within group (order by a.latency_ms) as p95
				from audit_log a
				where a.action like 'gateway.%'
					and a.latency_ms is not null
					and a.created_at > ${weekSince.toISOString()}::timestamp
					and a.created_at <= ${recentSince.toISOString()}::timestamp
					and a.project_id in (select project_id from recent)
				group by a.project_id
			)
			select r.project_id, p.name, p.team_id, r.requests, r.errors, r.p95, b.p95 as baseline
			from recent r
			join project p on p.id = r.project_id
			left join baseline b on b.project_id = r.project_id
		`)
	);
	const hour = now.toISOString().slice(0, 13);
	const drafts: NotificationDraft[] = [];
	for (const row of rows) {
		const requests = Number(row.requests);
		const errors = Number(row.errors);
		const errorRate = requests > 0 ? errors / requests : 0;
		const base = {
			projectId: row.project_id,
			teamId: row.team_id,
			href: `/app/projects/${row.project_id}`
		};
		if (errorRate > ERROR_RATE_LIMIT) {
			drafts.push({
				kind: 'project.error_rate',
				level: 'danger',
				title: `${row.name} is failing ${Math.round(errorRate * 100)}% of requests`,
				body: `${errors} of ${requests} requests in the last 15 minutes returned an error.`,
				dedupeKey: `project.error_rate:${row.project_id}:${hour}`,
				...base
			});
		}
		const p95 = row.p95 === null ? null : Number(row.p95);
		const baseline = row.baseline === null ? null : Number(row.baseline);
		if (p95 !== null && baseline !== null && baseline > 0 && p95 > baseline * LATENCY_FACTOR) {
			drafts.push({
				kind: 'project.latency',
				level: 'warn',
				title: `${row.name} is slower than usual`,
				body: `p95 latency is ${Math.round(p95)} ms over the last 15 minutes, against ${Math.round(baseline)} ms over the last 7 days.`,
				dedupeKey: `project.latency:${row.project_id}:${hour}`,
				...base
			});
		}
	}
	return drafts;
}

export interface SweepOptions {
	/** whether to run the traffic checks on this tick */
	spikes?: boolean;
}

/**
 * Run one sweep. Returns `ran: false` when another replica holds the lock and
 * owns this tick. Detection happens under the lock; delivery happens after it,
 * outside the transaction, so no network call holds a database transaction open.
 */
export async function runSweep(
	now = new Date(),
	options: SweepOptions = {}
): Promise<{ ran: boolean; emitted: number }> {
	const drafts = await db.transaction(async (tx) => {
		const lock = rowsOf<{ locked: boolean }>(
			await tx.execute(sql`select pg_try_advisory_xact_lock(${SWEEP_LOCK_KEY}::bigint) as locked`)
		);
		if (!lock[0]?.locked) return null;
		return [
			...(await expiringTokens(tx, now)),
			...(await unusedTokens(tx, now)),
			...(await providerAuthBursts(tx, now)),
			...((options.spikes ?? true) ? await trafficSpikes(tx, now) : [])
		];
	});
	if (!drafts) return { ran: false, emitted: 0 };

	let emitted = 0;
	for (const draft of drafts) {
		if (await emitNotification(draft)) emitted += 1;
	}
	return { ran: true, emitted };
}

let ticks = 0;

/** Start the periodic sweep in this process. Call once at boot. */
export function startNotificationSweep(): void {
	const timer = setInterval(() => {
		const spikes = ticks % SPIKE_EVERY_TICKS === 0;
		ticks += 1;
		runSweep(new Date(), { spikes }).catch((err) =>
			console.error('[notifications] sweep failed', err)
		);
	}, SWEEP_INTERVAL_MS);
	// don't keep the process alive just for the sweep
	if (typeof timer === 'object' && 'unref' in timer) timer.unref();
	import.meta.hot?.dispose(() => clearInterval(timer));
}
