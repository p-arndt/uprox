import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { gatewayState } from '#lib/features/shell/gateway-state.server.ts';
import { organizationName } from '#lib/server/email.ts';
import { publicGatewayUrl } from '#lib/server/gateway-client.ts';
import { hierarchy } from '#lib/server/teams.ts';
// Read at build time, so the rest of the manifest is never shipped to the browser.
import { version } from '../../../package.json';

export const load: LayoutServerLoad = async (event) => {
	const { user, access } = event.locals;
	if (!user || !access) {
		const target = event.url.pathname + event.url.search;
		redirect(302, `/login?redirectTo=${encodeURIComponent(target)}`);
	}
	const [{ showTeams, showProjects }, gateway] = await Promise.all([hierarchy(), gatewayState()]);
	return {
		version,
		user: { id: user.id, name: user.name, email: user.email },
		organizationName: organizationName(),
		bindings: [...access.bindings],
		showTeams,
		showProjects,
		gatewayUrl: publicGatewayUrl(event.url.origin),
		gateway
	};
};
