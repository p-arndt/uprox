import type { Actions, PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { can, visibilityOf } from '#lib/permissions.ts';
import { loadModelCatalog } from '#lib/server/models.ts';
import { PROVIDERS, getProvider } from '#lib/server/providers.ts';
import { contextWindowFor } from '#lib/features/models/context-windows.ts';
import {
	filterCatalog,
	parseCatalogFilters,
	providerOptionsFor
} from '#lib/features/models/catalog.ts';
import { priceSyncEnabled } from '#lib/server/price-sync.ts';
import { unpricedSummary } from '#lib/server/cost-backfill.ts';
import { priceActions } from './price-form.server.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const { scope } = await event.parent();
	const { models, unpriced } = await loadModelCatalog(visibilityOf(actor), scope);
	const all = models.map((m) => ({
		...m,
		contextWindow: contextWindowFor(m.model),
		providerLabel: m.providerId ? (getProvider(m.providerId)?.label ?? m.providerId) : 'Other'
	}));
	const filters = parseCatalogFilters(event.url.searchParams);
	const canManage = can(actor, 'pricing:manage');

	return {
		models: filterCatalog(all, filters),
		unpriced: unpriced.map((u) => ({
			...u,
			providerLabel: u.providerId ? (getProvider(u.providerId)?.label ?? u.providerId) : 'Other'
		})),
		filters,
		total: all.length,
		customCount: all.filter((m) => m.source === 'custom').length,
		monthRequests: all.reduce((sum, m) => sum + m.requests, 0),
		// the provider filter lists only providers that have models in the catalog
		providerOptions: providerOptionsFor(all, (id) => getProvider(id)?.label ?? id),
		providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label })),
		canManage,
		priceSync: priceSyncEnabled(),
		// instance-wide, across every team, so only price managers see the backlog
		costBackfill: canManage ? await unpricedSummary() : null
	};
};

export const actions: Actions = {
	create: priceActions.create,
	refresh: priceActions.refresh,
	backfill: priceActions.backfill
};
