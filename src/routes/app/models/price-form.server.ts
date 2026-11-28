import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { requirePermission } from '#lib/server/org.ts';
import {
	createOrgModelPrice,
	deleteOrgModelPrice,
	listEffectiveModelPrices,
	updateOrgModelPrice
} from '#lib/server/pricing.ts';
import { parseOptionalPrice, parsePrice } from '#lib/server/form.ts';
import { priceSyncEnabled, syncDefaultModelPrices } from '#lib/server/price-sync.ts';
import { audit } from '#lib/server/audit.ts';
import { backfillMissingCosts } from '#lib/server/cost-backfill.ts';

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
 * The long card's prompt-token threshold: blank = the 272k default (null),
 * otherwise a positive integer. Returns false when the value is invalid.
 */
function parseLongThreshold(value: FormDataEntryValue | null): number | null | false {
	const s = value
		?.toString()
		.trim()
		.replace(/[_,\s]/g, '');
	if (!s) return null;
	const n = Number(s);
	return Number.isInteger(n) && n >= 1 ? n : false;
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
	const longMinPromptTokens = parseLongThreshold(data.get('longMinPromptTokens'));
	if (longMinPromptTokens === false)
		return { error: 'Long-context threshold must be a positive whole number of tokens' } as const;
	return {
		prices: {
			provider: data.get('provider')?.toString() || null,
			inputPerMtok,
			outputPerMtok,
			cacheReadPerMtok,
			cacheWritePerMtok,
			...long,
			longMinPromptTokens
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
	/** Pull the LiteLLM price list now instead of waiting for the daily sync. */
	refresh: async (event: RequestEvent) => {
		const { userId } = await requirePermission(event, 'pricing:manage');
		if (!priceSyncEnabled())
			return fail(400, { action: 'refresh', message: 'Price sync is turned off (PRICE_SYNC=off)' });
		const count = await syncDefaultModelPrices();
		await audit({
			actorUserId: userId,
			action: 'pricing.sync',
			status: count != null ? 'ok' : 'error',
			detail: count != null ? `${count} prices from LiteLLM` : 'LiteLLM price list fetch failed'
		});
		if (count == null)
			return fail(502, {
				action: 'refresh',
				message: 'Could not fetch the LiteLLM price list — current prices were kept'
			});
		return { action: 'refresh', success: true, count };
	},
	/** Cost the requests recorded without a price, now that their model has one. */
	backfill: async (event: RequestEvent) => {
		const { userId } = await requirePermission(event, 'pricing:manage');
		const count = await backfillMissingCosts();
		await audit({
			actorUserId: userId,
			action: 'pricing.backfill',
			status: 'ok',
			detail: `${count} request costs backfilled`
		});
		return { action: 'backfill', success: true, count };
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
