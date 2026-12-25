/** The organization's limits and switches, stored in a single row. */
import { eq } from 'drizzle-orm';
import { m } from '#lib/paraglide/messages.js';
import { ORGANIZATION } from '#lib/permissions.ts';
import type { Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Executor } from '#lib/server/db/index.ts';
import { settings } from '#lib/server/db/schema.ts';
import { InputError } from '#lib/server/input.ts';
import {
	changedFields,
	limitChanges,
	limitsFromRow,
	NO_LIMITS,
	type Limits,
	type LimitsPatch
} from '#lib/server/limits.ts';

type SettingsRow = typeof settings.$inferSelect;

export interface SettingsSwitches {
	/** default of the "allow re-copying" switch on new tokens */
	tokensRecopyableDefault: boolean;
	budgetAlertsEnabled: boolean;
	/** percent of a budget at which the first alert goes out, 1 to 100 */
	budgetAlertThresholdPct: number;
	/** an extra recipient besides the organization's owners and admins */
	budgetAlertEmail: string | null;
	/** off: SSO sign-in no longer creates unknown users */
	ssoSignupEnabled: boolean;
	/** null keeps every request; otherwise older request_log rows are deleted */
	requestLogRetentionDays: number | null;
}

export type Settings = Limits & SettingsSwitches;

const SWITCH_DEFAULTS: SettingsSwitches = {
	tokensRecopyableDefault: false,
	budgetAlertsEnabled: false,
	budgetAlertThresholdPct: 80,
	budgetAlertEmail: null,
	ssoSignupEnabled: true,
	requestLogRetentionDays: null
};

const SWITCH_KEYS = Object.keys(SWITCH_DEFAULTS) as (keyof SettingsSwitches)[];

export async function getSettings(executor: Executor = db): Promise<Settings> {
	const [row] = await executor.select().from(settings).where(eq(settings.id, 1));
	return row ? fromRow(row) : { ...NO_LIMITS, ...SWITCH_DEFAULTS };
}

function fromRow(row: SettingsRow): Settings {
	return {
		...limitsFromRow(row),
		tokensRecopyableDefault: row.tokensRecopyableDefault,
		budgetAlertsEnabled: row.budgetAlertsEnabled,
		budgetAlertThresholdPct: row.budgetAlertThresholdPct,
		budgetAlertEmail: row.budgetAlertEmail,
		ssoSignupEnabled: row.ssoSignupEnabled,
		requestLogRetentionDays: row.requestLogRetentionDays
	};
}

export const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+$/;

function checkSwitches(patch: Partial<SettingsSwitches>): Partial<SettingsSwitches> {
	const out = { ...patch };
	const pct = patch.budgetAlertThresholdPct;
	if (pct !== undefined && !(Number.isInteger(pct) && pct >= 1 && pct <= 100)) {
		throw new InputError(m.settings_threshold_out_of_range(), 400, 'budgetAlertThresholdPct');
	}
	const days = patch.requestLogRetentionDays;
	if (
		days !== undefined &&
		days !== null &&
		!(Number.isInteger(days) && days >= 1 && days <= 3650)
	) {
		throw new InputError(m.settings_retention_out_of_range(), 400, 'requestLogRetentionDays');
	}
	if (patch.budgetAlertEmail !== undefined) {
		out.budgetAlertEmail = patch.budgetAlertEmail?.trim() || null;
		if (out.budgetAlertEmail && !EMAIL.test(out.budgetAlertEmail)) {
			throw new InputError(m.settings_email_invalid(), 400, 'budgetAlertEmail');
		}
	}
	return out;
}

/** Limits need `limits.write`, everything else `settings.write`, organization-wide. */
export async function updateSettings(
	actor: Actor,
	patch: Partial<SettingsSwitches> & { limits?: LimitsPatch }
): Promise<void> {
	const switches = checkSwitches(patch);
	await db.transaction(async (tx) => {
		await tx.insert(settings).values({ id: 1 }).onConflictDoNothing();
		const [row] = await tx.select().from(settings).where(eq(settings.id, 1)).for('update');
		if (!row) throw new Error('The settings row is missing');
		const set: Partial<SettingsRow> = await limitChanges(
			tx,
			actor,
			ORGANIZATION,
			limitsFromRow(row),
			patch.limits
		);
		const changed = SWITCH_KEYS.filter(
			(key) => switches[key] !== undefined && switches[key] !== row[key]
		);
		if (changed.length) actor.access.require('settings.write');
		for (const key of changed) Object.assign(set, { [key]: switches[key] });
		if (Object.keys(set).length === 0) return;
		await tx.update(settings).set(set).where(eq(settings.id, 1));
		await writeAudit(tx, actor, {
			action: 'settings.update',
			targetType: 'settings',
			detail: changedFields(set)
		});
	});
}
