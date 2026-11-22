import type { PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import {
	getAuditEntry,
	getAuditVolume,
	listAuditFacets,
	listAuditPage
} from '#lib/server/audit-queries.ts';
import { isUuid, parseRequestsFilter } from '#lib/features/requests/filter.ts';

export const load: PageServerLoad = async (event) => {
	const visible = visibilityOf(await requireOrg(event));
	const { scope } = await event.parent();
	const params = event.url.searchParams;
	// The page always starts at the newest row; later pages come from ./entries.
	const filter = { ...parseRequestsFilter(params), cursor: undefined };
	// The drawer's row. An id the caller may not read comes back empty, the same
	// as an unknown one, so the page never confirms that an id exists.
	const reqParam = params.get('req');
	const req = isUuid(reqParam) ? reqParam : null;

	const [page, volume, facets, entry] = await Promise.all([
		listAuditPage(filter, visible, undefined, scope),
		getAuditVolume(filter, visible, scope),
		listAuditFacets(visible, scope),
		req ? getAuditEntry(req, visible) : null
	]);
	return {
		filter,
		live: params.get('live') === '1',
		volume,
		facets,
		entry,
		req,
		...page
	};
};
