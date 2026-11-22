import { isHttpError } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { isOrgAdmin } from '#lib/permissions.ts';
import { playgroundModels } from '#lib/server/playground.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const mode = event.url.searchParams.get('mode') === 'compare' ? 'compare' : 'chat';
	const preselect = event.url.searchParams.get('model');

	try {
		const models = await playgroundModels(actor);
		return {
			mode,
			preselect,
			sandboxDisabled: false,
			models,
			isAdmin: isOrgAdmin(actor.role)
		};
	} catch (err) {
		// ensureSandbox refuses with 403 when an Org admin has turned sandboxes off
		if (isHttpError(err) && err.status === 403) {
			return {
				mode,
				preselect,
				sandboxDisabled: true,
				models: [],
				isAdmin: isOrgAdmin(actor.role)
			};
		}
		throw err;
	}
};
