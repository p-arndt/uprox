import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { onlyLimits } from '#lib/features/limits/limit-draft.ts';
import { limitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { getOidcConfig, ssoProviderName } from '#lib/server/auth-config.ts';
import { smtpConfigured } from '#lib/server/email.ts';
import { isOn } from '#lib/server/form.ts';
import { actionFailure } from '#lib/server/input.ts';
import { parseLimits } from '#lib/server/limits.ts';
import { getSettings, updateSettings } from '#lib/server/settings.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	const maySetLimits = access.can('limits.write');
	const mayChangeSettings = access.can('settings.write');
	if (!maySetLimits && !mayChangeSettings) {
		// rights on a single team or project: the audit log is all there is here
		if (access.canAnywhere('members.write')) redirect(302, '/app/settings/audit');
		error(403, 'settings.write is required');
	}
	const [settings, editor] = await Promise.all([
		getSettings(),
		maySetLimits ? limitsEditorData(access, { type: 'organization' }) : null
	]);
	return {
		organization: editor && { limits: onlyLimits(settings), editor },
		switches: mayChangeSettings
			? {
					tokensRecopyableDefault: settings.tokensRecopyableDefault,
					budgetAlertsEnabled: settings.budgetAlertsEnabled,
					budgetAlertThresholdPct: settings.budgetAlertThresholdPct,
					budgetAlertEmail: settings.budgetAlertEmail,
					ssoSignupEnabled: settings.ssoSignupEnabled,
					requestLogRetentionDays: settings.requestLogRetentionDays
				}
			: null,
		mailConfigured: smtpConfigured(),
		ssoName: getOidcConfig() ? ssoProviderName() : null
	};
};

type Patch = Parameters<typeof updateSettings>[1];

async function save(event: RequestEvent, read: (data: FormData) => Patch) {
	const actor = requireActor(event);
	try {
		await updateSettings(actor, read(await event.request.formData()));
	} catch (err) {
		return actionFailure(err);
	}
	return {};
}

export const actions: Actions = {
	limits: (event) => save(event, (data) => ({ limits: parseLimits(data) })),

	/** Threshold and address are not in the form while alerts are off, and then stay as they are. */
	alerts: (event) =>
		save(event, (data) => ({
			budgetAlertsEnabled: isOn(data.get('budgetAlertsEnabled')),
			budgetAlertThresholdPct: data.has('budgetAlertThresholdPct')
				? Number(data.get('budgetAlertThresholdPct') || NaN)
				: undefined,
			budgetAlertEmail: data.get('budgetAlertEmail')?.toString()
		})),

	/** Empty keeps every request. */
	requestLog: (event) =>
		save(event, (data) => {
			const days = data.get('requestLogRetentionDays')?.toString().trim() ?? '';
			return { requestLogRetentionDays: days === '' ? null : Number(days) };
		}),

	security: (event) =>
		save(event, (data) => ({
			tokensRecopyableDefault: isOn(data.get('tokensRecopyableDefault')),
			ssoSignupEnabled: data.has('hasSsoSignup') ? isOn(data.get('ssoSignupEnabled')) : undefined
		}))
};
