/**
 * Deletes request_log rows older than the retention period the organization set.
 * Off by default, so no update deletes data by itself. Budgets are kept in
 * spend_counter, which this never touches: a budget keeps the spend of deleted
 * requests, while Usage no longer shows those requests or their costs. Requests of
 * the current month that still lack a price stay until the month is over, because
 * the cost backfill can only charge a budget for rows that exist.
 */
import { and, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import { logError } from '#lib/server/log.ts';
import { getSettings } from '#lib/server/settings.ts';

const FIRST_SWEEP_MS = 60_000;
const SWEEP_INTERVAL_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * One batch in its own transaction. Returns how many rows it deleted, or null
 * when the sweep must stop: another replica holds the lock, or retention is off.
 * The setting is read under the lock, so switching it off ends a running sweep.
 */
async function sweepBatch(now: Date, batchSize: number): Promise<number | null> {
	return db.transaction(async (tx: Transaction) => {
		const [lock] = await tx.execute<{ locked: boolean }>(
			sql`select pg_try_advisory_xact_lock(hashtext('uprox.log_retention')) as locked`
		);
		if (!lock?.locked) return null;
		const days = (await getSettings(tx)).requestLogRetentionDays;
		if (days === null) return null;
		const cutoff = new Date(now.getTime() - days * DAY_MS);
		const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
		const oldest = tx
			.select({ id: requestLog.id })
			.from(requestLog)
			.where(
				and(
					lt(requestLog.createdAt, cutoff),
					or(
						isNotNull(requestLog.costUsd),
						isNull(requestLog.inputTokens),
						lt(requestLog.createdAt, month)
					)
				)
			)
			.orderBy(requestLog.createdAt)
			.limit(batchSize);
		const deleted = await tx
			.delete(requestLog)
			.where(inArray(requestLog.id, oldest))
			.returning({ id: requestLog.id });
		return deleted.length;
	});
}

/** Deletes every request older than the retention period; returns how many rows went. */
export async function sweepRequestLog(now = new Date(), batchSize = 5000): Promise<number> {
	let total = 0;
	for (;;) {
		const deleted = await sweepBatch(now, batchSize);
		if (deleted === null) return total;
		total += deleted;
		if (deleted < batchSize) return total;
	}
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Sweeps a minute after start and then hourly until the process ends. A failed pass is only logged. */
export function startLogRetention(): void {
	if (timer) return;
	const run = async () => {
		try {
			const deleted = await sweepRequestLog();
			if (deleted > 0) console.log(`[log-retention] deleted ${deleted} request log rows`);
		} catch (err) {
			logError('[log-retention] sweep failed', err);
		}
		schedule(SWEEP_INTERVAL_MS);
	};
	const schedule = (ms: number) => {
		timer = setTimeout(run, ms);
		// a pending sweep must not keep the process alive during shutdown
		timer.unref();
	};
	schedule(FIRST_SWEEP_MS);
}
