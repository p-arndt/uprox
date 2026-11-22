import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requirePermission, requireOrgAdminPage } from '#lib/server/org.ts';
import {
	createWebhookChannel,
	deleteWebhookChannel,
	listRules,
	listWebhookChannels,
	saveRules,
	sendTestNotification,
	type RuleEntry
} from '#lib/server/notifications/channels.ts';
import {
	EMAIL_CHANNEL,
	NOTIFICATION_KINDS,
	WEBHOOK_PRESETS,
	cellName,
	isWebhookPreset
} from '#lib/features/notifications/kinds.ts';
import { isOn } from '#lib/server/form.ts';

export const load: PageServerLoad = async (event) => {
	await requireOrgAdminPage(event);
	const [channels, rules] = await Promise.all([listWebhookChannels(), listRules()]);
	const explicit = new Map(rules.map((r) => [`${r.kind}|${r.channelKey}`, r.enabled]));
	// the matrix shows the effective switch: an explicit rule, or the kind's default
	const matrix: Record<string, boolean> = {};
	for (const kind of NOTIFICATION_KINDS) {
		const key = `${kind.id}|${EMAIL_CHANNEL}`;
		matrix[cellName(kind.id, EMAIL_CHANNEL)] = explicit.get(key) ?? kind.emailByDefault;
		for (const channel of channels) {
			matrix[cellName(kind.id, channel.id)] = explicit.get(`${kind.id}|${channel.id}`) ?? false;
		}
	}
	return {
		kinds: NOTIFICATION_KINDS.map((k) => ({
			id: k.id,
			label: k.label,
			description: k.description
		})),
		channels,
		matrix,
		presets: WEBHOOK_PRESETS
	};
};

export const actions: Actions = {
	save: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		const channels = await listWebhookChannels();
		const keys = [EMAIL_CHANNEL, ...channels.map((c) => c.id)];
		const entries: RuleEntry[] = [];
		for (const kind of NOTIFICATION_KINDS) {
			for (const channelKey of keys) {
				const name = cellName(kind.id, channelKey);
				if (!data.has(name)) continue;
				entries.push({ kind: kind.id, channelKey, enabled: isOn(data.get(name)) });
			}
		}
		await saveRules(entries);
		return { success: true };
	},

	addChannel: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		const name = String(data.get('name') ?? '').trim();
		const preset = String(data.get('preset') ?? '');
		const url = String(data.get('url') ?? '').trim();
		if (!name || name.length > 60) {
			return fail(400, {
				action: 'addChannel',
				message: 'Give the webhook a name of up to 60 characters'
			});
		}
		if (!isWebhookPreset(preset)) {
			return fail(400, { action: 'addChannel', message: 'Pick a webhook format' });
		}
		try {
			await createWebhookChannel({ name, preset, url });
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Could not add the webhook';
			return fail(400, { action: 'addChannel', message });
		}
		return { action: 'addChannel', success: true, message: `${name} added` };
	},

	deleteChannel: async (event) => {
		await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		const id = String(data.get('id') ?? '');
		if (!id || !(await deleteWebhookChannel(id))) {
			return fail(404, { action: 'deleteChannel', message: 'Webhook not found' });
		}
		return { action: 'deleteChannel', success: true, message: 'Webhook removed' };
	},

	test: async (event) => {
		const actor = await requirePermission(event, 'settings:manage');
		const data = await event.request.formData();
		const channelKey = String(data.get('channelKey') ?? '');
		const result = await sendTestNotification(channelKey, actor);
		if (!result.ok) {
			return fail(400, { action: 'test', channelKey, message: result.message });
		}
		return { action: 'test', channelKey, success: true, message: result.message };
	}
};
