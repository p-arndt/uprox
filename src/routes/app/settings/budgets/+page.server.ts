import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import { updateSettings } from '#lib/server/settings.ts';
import { isOn, parseOptionalPrice } from '#lib/server/form.ts';

export const actions: Actions = {
	save: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		// blank = clear (unlimited); otherwise must be a non-negative number
		const daily = parseOptionalPrice(data.get('dailyBudgetUsd'));
		const monthly = parseOptionalPrice(data.get('monthlyBudgetUsd'));
		if (daily === null || monthly === null) {
			return fail(400, { message: 'Budgets must be non-negative numbers' });
		}

		const enabled = isOn(data.get('budgetAlertsEnabled'));
		const pct = Number(data.get('budgetAlertThresholdPct'));
		if (enabled && (!Number.isFinite(pct) || pct < 1 || pct > 100)) {
			return fail(400, { message: 'Alert threshold must be between 1 and 100' });
		}
		const email = String(data.get('budgetAlertEmail') ?? '').trim();
		if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
			return fail(400, { message: 'Notification email is not a valid address' });
		}

		await updateSettings({
			dailyBudgetUsd: daily ?? null,
			monthlyBudgetUsd: monthly ?? null,
			budgetAlertsEnabled: enabled,
			// the threshold and email inputs are disabled (so not submitted) while
			// alerts are off; keep the stored values instead of overwriting them
			budgetAlertThresholdPct: enabled ? pct : undefined,
			budgetAlertEmail: data.has('budgetAlertEmail') ? email : undefined
		});
		return { success: true };
	}
};
