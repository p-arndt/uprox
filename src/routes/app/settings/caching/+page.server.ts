import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import { updateSettings } from '#lib/server/settings.ts';

export const actions: Actions = {
	save: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		const ttl = Number(data.get('cacheTtlSeconds'));
		if (!Number.isFinite(ttl) || ttl < 0) {
			return fail(400, { message: 'Cache TTL must be a non-negative number' });
		}
		await updateSettings({ cacheTtlSeconds: ttl });
		return { success: true };
	}
};
