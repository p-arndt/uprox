import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { localPath } from '$lib/features/auth/local-path';
import { auth } from '$lib/server/auth';

/** `redirectTo` is optional; an invitation returns to itself this way. */
export const POST: RequestHandler = async (event) => {
	const target = (await event.request.formData()).get('redirectTo')?.toString();
	await auth.api.signOut({ headers: event.request.headers });
	redirect(303, target ? localPath(target) : '/login');
};
