import { dev } from '$app/environment';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ url }) => {
	if (!dev) error(404, 'Not found');
	return { shell: url.searchParams.get('shell') };
};
