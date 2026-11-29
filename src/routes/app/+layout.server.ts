import type { LayoutServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { shellSummary } from '#lib/server/shell.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { SCOPED_ROUTE_IDS } from '#lib/features/scope/scope.ts';
import { loadScopeOptions, NO_SCOPE, resolveScope } from '#lib/server/scope.ts';
// The running build's version, straight from the manifest that `pnpm version`
// bumps — so it can never drift from a hand-maintained copy. Imported in a
// server load, so the rest of package.json (scripts, dependency list) is read at
// build time and never shipped to the browser.
import { DOCK_COOKIE } from '#lib/dock-state.ts';
import { version } from '../../../package.json';

export const load: LayoutServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const shell = await shellSummary(visibilityOf(actor));
	// Only the scoped pages carry a scope; the switcher and the queries read it from here.
	const scoped = SCOPED_ROUTE_IDS.includes(event.route.id ?? '');
	const scope = scoped ? await resolveScope(event.url, event.cookies, actor) : NO_SCOPE;

	return {
		version,
		// Read on the server so the first paint already has the right dock width.
		dockExpanded: event.cookies.get(DOCK_COOKIE) === 'expanded',
		user: { name: event.locals.user!.name, email: event.locals.user!.email },
		role: actor.role,
		// who the caller is in teams, so pages can show/hide controls via `can()`
		actor,
		shell,
		scoped,
		scope,
		scopeOptions: scoped ? await loadScopeOptions(actor, scope) : null
	};
};
