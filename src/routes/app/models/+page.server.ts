import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { modelRows } from '#lib/features/pricing/catalog.ts';
import { parsePriceForm } from '#lib/features/pricing/price-form.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { createAlias, deleteAlias, listAliases, updateAlias } from '#lib/server/aliases.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { listConnections } from '#lib/server/connections.ts';
import { backfillMissingCosts, unpricedSummary } from '#lib/server/cost-backfill.ts';
import { db } from '#lib/server/db/index.ts';
import { gatewayModels } from '#lib/server/gateway-client.ts';
import { actionFailure, InputError, requireId } from '#lib/server/input.ts';
import { priceSyncEnabled, syncDefaultModelPrices } from '#lib/server/price-sync.ts';
import {
	createOrgModelPrice,
	deleteOrgModelPrice,
	listEffectiveModelPrices
} from '#lib/server/pricing.ts';
import { PROVIDERS } from '#lib/server/providers.ts';
import { m } from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.hasAccess) error(403, m.connections_no_permission());
	const canConnect = access.can('connections.write');
	const [prices, connections, aliases, models, unpriced] = await Promise.all([
		listEffectiveModelPrices(),
		listConnections(access),
		listAliases(access),
		gatewayModels(),
		unpricedSummary(access.visibility('usage.read'))
	]);
	const listed = models.status === 'ok' ? models.data : null;
	return {
		rows: modelRows(prices, connections, listed ?? {}),
		prices,
		connections: connections.map(({ id, slug, label, provider }) => ({
			id,
			slug,
			label,
			provider
		})),
		/** null: the gateway does not answer, so availability is unknown */
		listed,
		gatewayProblem: canConnect && models.status === 'unavailable' ? models.reason : null,
		aliases: aliases.map(({ id, name, targets }) => ({ id, name, targets })),
		unpriced,
		priceSync: access.can('prices.write') && priceSyncEnabled(),
		providers: Object.values(PROVIDERS).map(({ id, label }) => ({ id, label }))
	};
};

const text = (data: FormData, name: string): string => {
	const value = data.get(name);
	return typeof value === 'string' ? value : '';
};

export const actions: Actions = {
	setPrice: async (event) => {
		const actor = requireActor(event);
		actor.access.require('prices.write');
		const data = await event.request.formData();
		const parsed = parsePriceForm((field) => text(data, field));
		if (!parsed.ok) {
			const [field, message] = Object.entries(parsed.errors)[0] ?? [];
			return fail(400, { message, field });
		}
		await createOrgModelPrice(parsed.input, actor);
	},

	resetPrice: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			const removed = await deleteOrgModelPrice(
				requireId(data.get('id'), m.models_price_not_found()),
				actor
			);
			if (!removed) throw new InputError(m.models_price_already_reset(), 404);
		} catch (err) {
			return actionFailure(err);
		}
	},

	/** Loads the public price list now instead of waiting for the daily run. */
	updatePrices: async (event) => {
		const actor = requireActor(event);
		actor.access.require('prices.write');
		if (!priceSyncEnabled()) return fail(400, { message: m.models_sync_off() });
		const count = await syncDefaultModelPrices();
		if (count === null) {
			return fail(502, {
				message: m.models_sync_failed()
			});
		}
		await writeAudit(db, actor, {
			action: 'price.sync',
			targetType: 'price',
			detail: `${count} models`
		});
		return { count };
	},

	/** Costs the requests recorded while their model had no price. */
	priceRequests: async (event) => {
		const actor = requireActor(event);
		actor.access.require('prices.write');
		const count = await backfillMissingCosts(actor.access.visibility('usage.read'));
		await writeAudit(db, actor, {
			action: 'price.backfill',
			targetType: 'price',
			detail: `${count} requests`
		});
	},

	saveAlias: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		const id = text(data, 'id');
		const input = {
			name: text(data, 'name'),
			targets: data.getAll('targets').filter((t) => typeof t === 'string')
		};
		try {
			if (id) await updateAlias(actor, id, input);
			else await createAlias(actor, input);
		} catch (err) {
			return actionFailure(err);
		}
	},

	deleteAlias: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			await deleteAlias(actor, text(data, 'id'));
		} catch (err) {
			return actionFailure(err);
		}
	}
};
