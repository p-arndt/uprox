import type { Actions, PageServerLoad } from './$types';
import { aliasUsing, testOutcome } from '#lib/features/connections/connections.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { listAliases } from '#lib/server/aliases.ts';
import {
	createConnection,
	deleteConnection,
	listConnections,
	rotateConnectionKey,
	testConnection,
	updateConnection
} from '#lib/server/connections.ts';
import { gatewayModels } from '#lib/server/gateway-client.ts';
import { actionFailure, InputError } from '#lib/server/input.ts';
import { m } from '#lib/paraglide/messages.js';
import { PROVIDERS } from '#lib/server/providers.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	access.require('connections.write');
	const [connections, aliases, models] = await Promise.all([
		listConnections(access),
		listAliases(access),
		gatewayModels()
	]);
	return {
		connections: connections.map((c) => ({
			...c,
			alias: aliasUsing(c.slug, aliases),
			// the gateway reports a connection it has not listed yet as an empty list
			models: (models.status === 'ok' && models.data[c.id]?.length) || null
		})),
		modelsUnavailable: models.status === 'unavailable' ? models.reason : null,
		providers: Object.values(PROVIDERS)
	};
};

const text = (data: FormData, name: string): string => {
	const value = data.get(name);
	return typeof value === 'string' ? value : '';
};

/** Basic auth is stored as one "user:password" value, which a colon in the user would break. */
function credential(data: FormData): string {
	if (!data.has('user') && !data.has('password')) return text(data, 'key');
	const user = text(data, 'user').trim();
	const password = text(data, 'password');
	if (user.includes(':')) {
		throw new InputError(m.connections_user_colon(), 400, 'user');
	}
	if (!user && password) throw new InputError(m.connections_enter_user(), 400, 'user');
	return user ? `${user}:${password}` : '';
}

const priority = (data: FormData) => Number(text(data, 'priority').trim() || 0);
const nativeResponses = (data: FormData) => text(data, 'nativeResponses') === 'true';

export const actions: Actions = {
	create: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		const label = text(data, 'label').trim();
		try {
			const created = await createConnection(actor, {
				provider: text(data, 'provider'),
				label,
				slug: text(data, 'slug'),
				baseUrl: text(data, 'baseUrl'),
				key: credential(data),
				priority: priority(data),
				nativeResponses: nativeResponses(data)
			});
			return { connection: { ...created, label } };
		} catch (err) {
			return actionFailure(err);
		}
	},

	update: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		const rekeyed = ['key', 'user', 'password'].some((name) => data.has(name));
		try {
			await updateConnection(actor, text(data, 'id'), {
				label: text(data, 'label'),
				slug: text(data, 'slug'),
				priority: priority(data),
				...(data.has('baseUrl') ? { baseUrl: text(data, 'baseUrl') } : {}),
				...(data.has('nativeResponses') ? { nativeResponses: nativeResponses(data) } : {}),
				...(rekeyed ? { key: credential(data) } : {})
			});
		} catch (err) {
			return actionFailure(err);
		}
	},

	replaceKey: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			await rotateConnectionKey(actor, text(data, 'id'), credential(data));
		} catch (err) {
			return actionFailure(err);
		}
	},

	test: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			return { outcome: testOutcome(await testConnection(actor, text(data, 'id'))) };
		} catch (err) {
			return actionFailure(err);
		}
	},

	delete: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			await deleteConnection(actor, text(data, 'id'));
		} catch (err) {
			return actionFailure(err);
		}
	}
};
