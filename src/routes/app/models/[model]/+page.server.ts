import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { loadModelCatalog, projectUsageFor } from '#lib/server/models.ts';
import { getProvider } from '#lib/server/providers.ts';
import { contextWindowFor } from '#lib/features/models/context-windows.ts';
import { priceActions } from '../price-form.server.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const { scope } = await event.parent();
	const { models, lines } = await loadModelCatalog(visibilityOf(actor), scope);

	// The URL carries the model as the catalog spells it, so a case-only difference
	// in a hand-typed link still finds the row.
	const wanted = event.params.model.toLowerCase();
	const model = models.find((m) => m.model.toLowerCase() === wanted);
	if (!model) error(404, 'Model not found');

	return {
		model: {
			...model,
			contextWindow: contextWindowFor(model.model),
			providerLabel: model.providerId
				? (getProvider(model.providerId)?.label ?? model.providerId)
				: 'Other'
		},
		projects: projectUsageFor(lines, model.model),
		editRequested: event.url.searchParams.get('edit') === '1'
	};
};

export const actions = priceActions;
