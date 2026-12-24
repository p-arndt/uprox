/**
 * Mails the organization's owners and admins when a budget nears or reaches its
 * limit. A sweep compares the gateway's spend counters with the budgets of all
 * four levels once a minute, so alerts cost a request nothing.
 */
import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { ORIGIN } from '$app/env/private';
import { db, type Transaction } from '#lib/server/db/index.ts';
import {
	budgetAlertState,
	project,
	role,
	roleBinding,
	spendCounter,
	team,
	token,
	user
} from '#lib/server/db/schema.ts';
import { organizationName, sendBudgetAlertEmail, smtpConfigured } from '#lib/server/email.ts';
import { logError } from '#lib/server/log.ts';
import { getSettings, type Settings } from '#lib/server/settings.ts';

const SWEEP_INTERVAL_MS = 60_000;

type Level = 'warn' | 'over';
type Window = 'day' | 'month';
type ScopeType = 'organization' | 'team' | 'project' | 'token';

/** The gateway's id for the one organization pool. */
const ORGANIZATION_ID = 'organization';

interface Pool {
	scopeType: ScopeType;
	scopeId: string;
	name: string;
	window: Window;
	budgetUsd: number;
}

interface Alert extends Pool {
	windowStart: Date;
	level: Level;
	spentUsd: number;
	/** what the state row held before, to restore when the mail fails */
	previous: typeof budgetAlertState.$inferSelect | undefined;
}

/** Budgets are calendar periods in UTC, like in gateway/internal/domain. */
function windowStarts(now: Date): Record<Window, Date> {
	return {
		day: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
		month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
	};
}

async function loadPools(tx: Transaction, settings: Settings): Promise<Pool[]> {
	const columns = <T extends typeof team | typeof project | typeof token>(table: T) => ({
		id: table.id,
		name: table.name,
		daily: table.dailyBudgetUsd,
		monthly: table.monthlyBudgetUsd
	});
	const hasBudget = (table: typeof team | typeof project | typeof token) =>
		or(isNotNull(table.dailyBudgetUsd), isNotNull(table.monthlyBudgetUsd));
	const teams = await tx
		.select(columns(team))
		.from(team)
		.where(and(isNull(team.deletedAt), hasBudget(team)));
	const projects = await tx
		.select(columns(project))
		.from(project)
		.where(and(isNull(project.deletedAt), hasBudget(project)));
	const tokens = await tx
		.select(columns(token))
		.from(token)
		.where(and(isNull(token.revokedAt), hasBudget(token)));

	const pools: Pool[] = [];
	const add = (
		scopeType: ScopeType,
		row: { id: string; name: string; daily: unknown; monthly: unknown }
	) => {
		for (const [window, limit] of [
			['day', row.daily],
			['month', row.monthly]
		] as const) {
			if (limit === null) continue;
			pools.push({
				scopeType,
				scopeId: row.id,
				name: row.name,
				window,
				budgetUsd: Number(limit)
			});
		}
	};
	add('organization', {
		id: ORGANIZATION_ID,
		name: 'The organization',
		daily: settings.dailyBudgetUsd,
		monthly: settings.monthlyBudgetUsd
	});
	for (const row of teams) add('team', { ...row, name: `Team ${row.name}` });
	for (const row of projects) add('project', { ...row, name: `Project ${row.name}` });
	for (const row of tokens) add('token', { ...row, name: `Token ${row.name}` });
	return pools;
}

const poolKey = (p: { scopeType: string; scopeId: string; window: string }) =>
	`${p.scopeType}:${p.scopeId}:${p.window}`;

/**
 * Finds the alerts that are due and marks them as sent. Claiming before sending
 * keeps the transaction, and the lock, free of slow mail servers.
 */
async function claimAlerts(tx: Transaction, settings: Settings, now: Date): Promise<Alert[]> {
	const pools = await loadPools(tx, settings);
	if (pools.length === 0) return [];
	const starts = windowStarts(now);
	const counters = await tx
		.select()
		.from(spendCounter)
		.where(
			or(
				...(['day', 'month'] as const).map((w) =>
					and(eq(spendCounter.window, w), eq(spendCounter.windowStart, starts[w]))
				)
			)
		);
	const spent = new Map(counters.map((c) => [poolKey(c), Number(c.spentUsd)]));
	const sent = new Map((await tx.select().from(budgetAlertState)).map((s) => [poolKey(s), s]));

	const alerts: Alert[] = [];
	for (const pool of pools) {
		const spentUsd = spent.get(poolKey(pool)) ?? 0;
		const level: Level | null =
			spentUsd >= pool.budgetUsd
				? 'over'
				: spentUsd * 100 >= pool.budgetUsd * settings.budgetAlertThresholdPct
					? 'warn'
					: null;
		if (!level) continue;
		const windowStart = starts[pool.window];
		const previous = sent.get(poolKey(pool));
		const sameWindow = previous?.windowStart.getTime() === windowStart.getTime();
		if (sameWindow && (previous?.lastLevel === 'over' || previous?.lastLevel === level)) continue;
		alerts.push({ ...pool, windowStart, level, spentUsd, previous });
		await saveState(tx, { ...pool, windowStart, lastLevel: level, sentAt: now });
	}
	return alerts;
}

async function saveState(
	executor: Pick<Transaction, 'insert'>,
	state: typeof budgetAlertState.$inferSelect
): Promise<void> {
	const { scopeType, scopeId, window, windowStart, lastLevel, sentAt } = state;
	await executor
		.insert(budgetAlertState)
		.values({ scopeType, scopeId, window, windowStart, lastLevel, sentAt })
		.onConflictDoUpdate({
			target: [budgetAlertState.scopeType, budgetAlertState.scopeId, budgetAlertState.window],
			set: { windowStart, lastLevel, sentAt }
		});
}

/** Forgets an alert that could not be mailed, so the next sweep tries again. */
async function releaseAlert(alert: Alert): Promise<void> {
	if (alert.previous) return saveState(db, alert.previous);
	await db
		.delete(budgetAlertState)
		.where(
			and(
				eq(budgetAlertState.scopeType, alert.scopeType),
				eq(budgetAlertState.scopeId, alert.scopeId),
				eq(budgetAlertState.window, alert.window)
			)
		);
}

async function recipients(extra: string | null): Promise<string[]> {
	const rows = await db
		.selectDistinct({ email: user.email })
		.from(roleBinding)
		.innerJoin(role, eq(role.id, roleBinding.roleId))
		.innerJoin(user, eq(user.id, roleBinding.userId))
		.where(and(eq(roleBinding.scopeType, 'organization'), inArray(role.key, ['owner', 'admin'])));
	return [...new Set([...rows.map((r) => r.email), ...(extra ? [extra] : [])])];
}

/**
 * One pass over all budgets; returns how many alerts were mailed. The advisory
 * lock lets a single replica work while the others skip the round. It belongs to
 * the transaction, so it also works behind a connection pooler.
 */
export async function sweepBudgetAlerts(now = new Date()): Promise<number> {
	// without mail the console's own budget banner is the only alert, and claiming
	// one here would silence it for the day mail gets configured
	if (!smtpConfigured()) return 0;
	const settings = await getSettings();
	if (!settings.budgetAlertsEnabled) return 0;

	const alerts = await db.transaction(async (tx) => {
		const [lock] = await tx.execute<{ locked: boolean }>(
			sql`select pg_try_advisory_xact_lock(hashtext('uprox.budget_alerts')) as locked`
		);
		return lock?.locked ? claimAlerts(tx, settings, now) : [];
	});
	if (alerts.length === 0) return 0;

	const to = await recipients(settings.budgetAlertEmail);
	let mailed = 0;
	for (const alert of alerts) {
		const ok = await sendBudgetAlertEmail({
			to,
			orgName: organizationName(),
			subject: alert.name,
			window: alert.window === 'day' ? 'daily' : 'monthly',
			level: alert.level,
			spentUsd: alert.spentUsd,
			budgetUsd: alert.budgetUsd,
			pct: Math.floor((alert.spentUsd / alert.budgetUsd) * 100),
			usageUrl: ORIGIN ? `${ORIGIN}/app/usage` : null
		});
		if (ok) mailed++;
		else await releaseAlert(alert);
	}
	return mailed;
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Sweeps every minute until the process ends. A failed pass is only logged. */
export function startBudgetAlerts(): void {
	if (timer) return;
	const run = async () => {
		try {
			await sweepBudgetAlerts();
		} catch (err) {
			logError('[budget-alerts] sweep failed', err);
		}
		schedule();
	};
	const schedule = () => {
		timer = setTimeout(run, SWEEP_INTERVAL_MS);
		// a pending sweep must not keep the process alive during shutdown
		timer.unref();
	};
	schedule();
}
