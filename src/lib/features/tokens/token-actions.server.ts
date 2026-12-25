/**
 * The form actions of /app/tokens. The token page and the project page post here too,
 * so every change to a token has one address.
 */
import { fail, type RequestEvent } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { requireActor } from '#lib/server/access.ts';
import { isOn } from '#lib/server/form.ts';
import { actionFailure } from '#lib/server/input.ts';
import { parseLimits } from '#lib/server/limits.ts';
import {
	createToken,
	revealToken,
	revokeToken,
	revokeTokens,
	rotateToken,
	updateToken
} from '#lib/server/tokens.ts';
import { endpointsFrom, expiryFrom, nameFrom } from './token-input.server';

/** Runs one change; a problem the user can correct becomes a form failure. */
async function change<T>(run: () => Promise<T>) {
	try {
		return await run();
	} catch (err) {
		return actionFailure(err);
	}
}

const text = (data: FormData, name: string) => data.get(name)?.toString() ?? '';

export const tokenActions = {
	create: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			const token = await createToken(actor, {
				name: nameFrom(data),
				projectId: text(data, 'projectId') || null,
				environment: text(data, 'environment'),
				endpoints: endpointsFrom(data),
				expiresAt: expiryFrom(data),
				recopyable: data.has('recopyableField') ? isOn(data.get('recopyable')) : undefined,
				limits: parseLimits(data)
			});
			return { token };
		});
	},
	update: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			await updateToken(actor, text(data, 'id'), {
				name: nameFrom(data),
				projectId: text(data, 'projectId') || undefined,
				environment: data.has('environment') ? text(data, 'environment') : undefined,
				endpoints: endpointsFrom(data),
				expiresAt: expiryFrom(data),
				recopyable: isOn(data.get('forget')) ? false : undefined
			});
			return { saved: true };
		});
	},
	limits: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			await updateToken(actor, event.params.id ?? '', { limits: parseLimits(data) });
			return { saved: true };
		});
	},
	rotate: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => ({ token: await rotateToken(actor, text(data, 'id')) }));
	},
	reveal: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => ({ token: await revealToken(actor, text(data, 'id')) }));
	},
	revoke: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		const ids = data.getAll('id').map(String);
		if (ids.length === 0) return fail(400, { message: m.tokens_select_at_least_one() });
		return change(async () => {
			if (ids.length === 1) await revokeToken(actor, ids[0]!);
			else await revokeTokens(actor, ids);
			return { revoked: ids.length };
		});
	}
};
