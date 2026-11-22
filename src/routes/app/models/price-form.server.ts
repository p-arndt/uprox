import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { requirePermission } from '#lib/server/org.ts';
import {
	createOrgModelPrice,
	deleteOrgModelPrice,
	listEffectiveModelPrices,
	updateOrgModelPrice
} from '#lib/server/pricing.ts';
import { parseOptionalPrice, parsePrice } from '#lib/server/form.ts';

/**
 * Parse the four optional long-context fields. Returns the parsed set, or null
 * if any present value isn't a non-negative number. A blank long input rate
 * leaves the model on a single rate card.
 */
function parseLongTier(data: FormData) {
	const fields = [
		'longInputPerMtok',
		'longOutputPerMtok',
		'longCacheReadPerMtok',
		'longCacheWritePerMtok'
	] as const;
	const out: Partial<Record<(typeof fields)[number], number | null | undefined>> = {};
	for (const f of fields) {
		const v = parseOptionalPrice(data.get(f));
		if (v === null) return null;
		// undefined (blank) is stored as an explicit null so clearing a field in the
		// edit form actually removes the rate rather than silently keeping the old one.
		out[f] = v ?? null;
	}
	return out;
}

/**
 * Parse and validate the rate-card fields shared by create and update. Returns
 * the prices, or a validation message.
 */
function parsePriceForm(data: FormData) {
	const inputPerMtok = parsePrice(data.get('inputPerMtok'));
	const outputPerMtok = parsePrice(data.get('outputPerMtok'));
	if (inputPerMtok === null || outputPerMtok === null)
		return { error: 'Prices must be non-negative numbers' } as const;
	const cacheReadPerMtok = parseOptionalPrice(data.get('cacheReadPerMtok'));
	const cacheWritePerMtok = parseOptionalPrice(data.get('cacheWritePerMtok'));
	if (cacheReadPerMtok === null || cacheWritePerMtok === null)
		return { error: 'Cache prices must be non-negative numbers' } as const;
	const long = parseLongTier(data);
	if (long === null) return { error: 'Long-context prices must be non-negative numbers' } as const;
	return {
		prices: {
			provider: data.get('provider')?.toString() || null,
			inputPerMtok,
			outputPerMtok,
			cacheReadPerMtok,
			cacheWritePerMtok,
			...long
		}
	};
}

/**
 * The price actions every Models page shares. They are the only writers of
 * custom prices from the UI, and each checks `pricing:manage` itself, so a
 * member posting by hand is refused even though the controls are hidden.
 */
export const priceActions = {
	create: async (event: RequestEvent) => {
		const { userId } = await requirePermission(event, 'pricing:manage');
		const data = await event.request.formData();
		const model = data.get('model')?.toString().trim();
		if (!model) return fail(400, { action: 'create', message: 'Model is required' });
		const parsed = parsePriceForm(data);
		if ('error' in parsed) return fail(400, { action: 'create', message: parsed.error });
		await createOrgModelPrice({ model, ...parsed.prices }, userId);
		return { action: 'create', success: true };
	},
	update: async (event: RequestEvent) => {
		const { userId } = await requirePermission(event, 'pricing:manage');
		const data = await event.request.formData();
		const id = data.get('id')?.toString();
		if (!id) return fail(400, { action: 'update', message: 'Missing id' });
		const parsed = parsePriceForm(data);
		if ('error' in parsed) return fail(400, { action: 'update', message: parsed.error });
		const row = await updateOrgModelPrice(id, parsed.prices, userId);
		if (!row) return fail(404, { action: 'update', message: 'Not found' });
		return { action: 'update', success: true };
	},
	delete: async (event: RequestEvent) => {
		const { userId } = await requirePermission(event, 'pricing:manage');
		const data = await event.request.formData();
		const id = data.get('id')?.toString();
		if (!id) return fail(400, { action: 'delete', message: 'Missing id' });
		const row = await deleteOrgModelPrice(id, userId);
		// Reverting a custom-only model removes it outright. Its page would now be a
		// 404, so send the caller back to the catalog instead.
		if (row) {
			const remains = (await listEffectiveModelPrices()).some((p) => p.model === row.model);
			if (!remains) redirect(303, '/app/models');
		}
		return { action: 'delete', success: true };
	}
};
