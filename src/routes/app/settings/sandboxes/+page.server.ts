import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import { updateSettings } from '#lib/server/settings.ts';
import { isOn } from '#lib/server/form.ts';

export const actions: Actions = {
	save: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		const budget = Number(data.get('sandboxMonthlyBudgetUsd'));
		const ttl = Number(data.get('sandboxTokenTtlDays'));
		if (!Number.isFinite(budget) || budget < 0) {
			return fail(400, { message: 'Sandbox budget must be a non-negative number' });
		}
		if (!Number.isInteger(ttl) || ttl < 1 || ttl > 365) {
			return fail(400, { message: 'Token lifetime must be between 1 and 365 days' });
		}
		await updateSettings({
			sandboxEnabled: isOn(data.get('sandboxEnabled')),
			sandboxMonthlyBudgetUsd: budget,
			sandboxTokenTtlDays: ttl
		});
		return { success: true };
	}
};
