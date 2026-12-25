/**
 * The limit fields organization, team, project and token share: parsing,
 * validation and the permission to change them. How the levels combine is decided
 * by the gateway alone (see #lib/server/gateway-client).
 */
import { inArray } from 'drizzle-orm';
import { m } from '#lib/paraglide/messages.js';
import { modelPatternsError } from '#lib/model-patterns.ts';
import type { Scope } from '#lib/permissions.ts';
import type { Actor } from '#lib/server/access.ts';
import type { Transaction } from '#lib/server/db/index.ts';
import { providerConnection, type settings } from '#lib/server/db/schema.ts';
import { InputError, isId } from '#lib/server/input.ts';

export interface Limits {
	/** connection ids; null = unrestricted, empty = none */
	allowedConnections: string[] | null;
	/** model names, a trailing * matches a prefix; null = unrestricted, empty = none */
	allowedModels: string[] | null;
	dailyBudgetUsd: number | null;
	monthlyBudgetUsd: number | null;
	requestsPerMinute: number | null;
	/** 0 switches the response cache off for everything below */
	cacheTtlSeconds: number | null;
}

/** Only the fields present are changed; null removes the limit. */
export type LimitsPatch = Partial<Limits>;

export const NO_LIMITS: Readonly<Limits> = {
	allowedConnections: null,
	allowedModels: null,
	dailyBudgetUsd: null,
	monthlyBudgetUsd: null,
	requestsPerMinute: null,
	cacheTtlSeconds: null
};

const LIMIT_KEYS = Object.keys(NO_LIMITS) as (keyof Limits)[];

/** The limit columns as stored: numerics arrive as strings. */
export type LimitColumns = Pick<typeof settings.$inferSelect, keyof Limits>;

export function limitsFromRow(row: LimitColumns): Limits {
	return {
		allowedConnections: row.allowedConnections,
		allowedModels: row.allowedModels,
		dailyBudgetUsd: row.dailyBudgetUsd === null ? null : Number(row.dailyBudgetUsd),
		monthlyBudgetUsd: row.monthlyBudgetUsd === null ? null : Number(row.monthlyBudgetUsd),
		requestsPerMinute: row.requestsPerMinute,
		cacheTtlSeconds: row.cacheTtlSeconds
	};
}

const LABELS: Record<keyof Limits, () => string> = {
	allowedConnections: m.limits_field_allowed_connections,
	allowedModels: m.limits_field_allowed_models,
	dailyBudgetUsd: m.limits_field_daily_budget,
	monthlyBudgetUsd: m.limits_field_monthly_budget,
	requestsPerMinute: m.limits_field_requests_per_minute,
	cacheTtlSeconds: m.limits_field_cache_lifetime
};

const MAX_BUDGET_USD = 100_000_000;
/** The columns are 32-bit integers. */
const MAX_INT = 2_147_483_647;
const MAX_LIST = 200;

function parseNumber(data: FormData, key: keyof Limits): number | null | undefined {
	const raw = data.get(key);
	if (raw === null) return undefined;
	const text = raw.toString().trim();
	if (!text) return null;
	// Number() would also take "0x10", "1e9" and "Infinity"
	if (!/^\d+(\.\d+)?$/.test(text)) {
		throw new InputError(m.limits_err_not_positive({ name: LABELS[key]() }), 400, key);
	}
	return Number(text);
}

/**
 * A list field, given repeatedly or separated by commas or line breaks. The
 * `mode` field ("all" or "selected") is what tells "no restriction" from
 * "nothing allowed"; without it a blank list means no restriction.
 */
function parseList(
	data: FormData,
	key: 'allowedConnections' | 'allowedModels',
	modeKey: string
): string[] | null | undefined {
	const mode = data.get(modeKey);
	if (mode === 'all') return null;
	if (mode === null && !data.has(key)) return undefined;
	const items = data
		.getAll(key)
		.flatMap((v) => v.toString().split(/[,\n]/))
		.map((v) => v.trim())
		.filter(Boolean);
	return items.length || mode === 'selected' ? items : null;
}

/**
 * Reads the limit fields of a form. A blank field removes the limit, an absent
 * one stays out of the patch, so a form without limit fields changes none.
 * Restricting to an empty selection needs `connectionAccess=selected` or
 * `modelAccess=selected`.
 */
export function parseLimits(data: FormData): LimitsPatch {
	const patch: LimitsPatch = {
		allowedConnections: parseList(data, 'allowedConnections', 'connectionAccess'),
		allowedModels: parseList(data, 'allowedModels', 'modelAccess'),
		dailyBudgetUsd: parseNumber(data, 'dailyBudgetUsd'),
		monthlyBudgetUsd: parseNumber(data, 'monthlyBudgetUsd'),
		requestsPerMinute: parseNumber(data, 'requestsPerMinute'),
		cacheTtlSeconds: parseNumber(data, 'cacheTtlSeconds')
	};
	return validateLimits(patch);
}

function checkBudget(patch: LimitsPatch, key: 'dailyBudgetUsd' | 'monthlyBudgetUsd') {
	const value = patch[key];
	if (value == null) return;
	// anything below a cent is a typo, and would block the first request
	if (!(value >= 0.01 && value <= MAX_BUDGET_USD)) {
		throw new InputError(m.limits_err_budget_range({ name: LABELS[key]() }), 400, key);
	}
}

function checkInteger(
	patch: LimitsPatch,
	key: 'requestsPerMinute' | 'cacheTtlSeconds',
	min: number
) {
	const value = patch[key];
	if (value == null) return;
	if (!Number.isInteger(value) || value < min || value > MAX_INT) {
		throw new InputError(m.limits_err_whole_number({ name: LABELS[key](), min }), 400, key);
	}
}

/** Checks every present field and drops duplicates and absent keys. */
export function validateLimits(patch: LimitsPatch): LimitsPatch {
	checkBudget(patch, 'dailyBudgetUsd');
	checkBudget(patch, 'monthlyBudgetUsd');
	checkInteger(patch, 'requestsPerMinute', 1);
	checkInteger(patch, 'cacheTtlSeconds', 0);

	const out: LimitsPatch = {};
	for (const key of LIMIT_KEYS) {
		if (patch[key] !== undefined) Object.assign(out, { [key]: patch[key] });
	}
	for (const key of ['allowedConnections', 'allowedModels'] as const) {
		const list = out[key];
		if (!list) continue;
		if (list.length > MAX_LIST) {
			throw new InputError(
				m.limits_err_list_too_long({ name: LABELS[key](), max: MAX_LIST }),
				400,
				key
			);
		}
		out[key] = [...new Set(list)];
	}
	if (out.allowedConnections && !out.allowedConnections.every(isId)) {
		throw new InputError(m.limits_err_unknown_connection(), 400, 'allowedConnections');
	}
	const modelsError = modelPatternsError(out.allowedModels ?? []);
	if (modelsError) throw new InputError(modelsError, 400, 'allowedModels');
	return out;
}

const comparable = (value: Limits[keyof Limits] | undefined) =>
	JSON.stringify(Array.isArray(value) ? [...value].sort() : value);

/**
 * The columns to write for `patch`, holding only what differs from `current`.
 * Any difference needs `limits.write` on the scope: this is the one place that
 * decides it, so every module that stores limits goes through here.
 */
export async function limitChanges(
	tx: Transaction,
	actor: Actor,
	scope: Scope,
	current: Readonly<Limits>,
	patch: LimitsPatch | undefined
): Promise<Partial<LimitColumns>> {
	if (!patch) return {};
	const next = validateLimits(patch);
	const changed = LIMIT_KEYS.filter(
		(key) => next[key] !== undefined && comparable(next[key]) !== comparable(current[key])
	);
	if (changed.length === 0) return {};
	actor.access.require('limits.write', scope);

	if (changed.includes('allowedConnections') && next.allowedConnections?.length) {
		// the lock keeps a concurrent delete from leaving a dead id behind
		const found = await tx
			.select({ id: providerConnection.id })
			.from(providerConnection)
			.where(inArray(providerConnection.id, next.allowedConnections))
			.for('share');
		if (found.length !== next.allowedConnections.length) {
			throw new InputError(m.limits_err_unknown_connection(), 400, 'allowedConnections');
		}
	}
	const columns: Partial<LimitColumns> = {};
	for (const key of changed) {
		const value = next[key];
		Object.assign(columns, {
			[key]: key.endsWith('BudgetUsd') && value !== null ? String(value) : value
		});
	}
	return columns;
}

/** The names of the changed fields, for the audit log. */
export const changedFields = (columns: object): string | null =>
	Object.keys(columns).join(', ') || null;
