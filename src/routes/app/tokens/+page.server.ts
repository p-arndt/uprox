import type { Actions, PageServerLoad } from './$types';
import { tokenActions } from '$lib/features/tokens/token-actions.server';
import { tokenCreateOptions } from '$lib/features/tokens/create-options.server';
import { tokenRows } from '$lib/features/tokens/token-rows.server';
import { forbidden, requireAccess } from '$lib/server/access';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('tokens.read')) forbidden();
	const tokens = await tokenRows(access);
	return { tokens, ...(await tokenCreateOptions(access, tokens)) };
};

export const actions: Actions = {
	create: tokenActions.create,
	update: tokenActions.update,
	rotate: tokenActions.rotate,
	reveal: tokenActions.reveal,
	revoke: tokenActions.revoke
};
