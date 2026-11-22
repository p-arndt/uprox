import type { Actions } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import { updateSettings } from '#lib/server/settings.ts';
import { isOn } from '#lib/server/form.ts';

export const actions: Actions = {
	save: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		// SSO signup is only rendered when OIDC is configured; without the field
		// in the form, the stored value must stay as it is.
		await updateSettings({
			tokensRecopyableDefault: isOn(data.get('tokensRecopyableDefault')),
			...(data.has('ssoSignupEnabled')
				? { ssoSignupEnabled: isOn(data.get('ssoSignupEnabled')) }
				: {})
		});
		return { success: true };
	}
};
