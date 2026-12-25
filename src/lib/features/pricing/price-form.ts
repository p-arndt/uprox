/** The price form's fields and their checks, shared by the dialog and the action. */
import type { EffectiveModelPrice, ModelPriceInput } from '#lib/server/pricing.ts';
import { m } from '#lib/paraglide/messages.js';

export const LONG_PRICE_FIELDS = [
	'longInputPerMtok',
	'longOutputPerMtok',
	'longCacheReadPerMtok',
	'longCacheWritePerMtok'
] as const;

export const PRICE_FIELDS = [
	'inputPerMtok',
	'outputPerMtok',
	'cacheReadPerMtok',
	'cacheWritePerMtok',
	...LONG_PRICE_FIELDS
] as const;

export const TOKEN_FIELDS = ['longMinPromptTokens', 'maxOutputTokens'] as const;

type PriceField = (typeof PRICE_FIELDS)[number];
type TokenField = (typeof TOKEN_FIELDS)[number];
export type PriceFormField = 'model' | 'provider' | PriceField | TokenField;
export type PriceFormValues = Record<PriceFormField, string>;
export type PriceFormErrors = Partial<Record<PriceFormField, string>>;

/** The columns hold 8 digits before the point and 4 after it. */
const MAX_PRICE = 99_999_999;
const MAX_TOKENS = 2_147_483_647;

function readPrice(text: string): number | string | null {
	if (!text) return null;
	if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) return m.models_price_number();
	if (/\.\d{5}/.test(text)) return m.models_price_decimals();
	const value = Number(text);
	return value > MAX_PRICE ? m.models_price_too_high() : value;
}

function readTokens(text: string): number | string | null {
	if (!text) return null;
	const digits = text.replace(/[\s,_]/g, '');
	const value = Number(digits);
	return /^\d+$/.test(digits) && value >= 1 && value <= MAX_TOKENS
		? value
		: m.models_tokens_whole();
}

function checkModel(model: string): string | null {
	if (!model) return m.models_model_required();
	if (/[\s*,]/.test(model)) return m.models_model_chars();
	return model.length > 200 ? m.models_model_length() : null;
}

export type ParsedPriceForm =
	{ ok: true; input: ModelPriceInput } | { ok: false; errors: PriceFormErrors };

/** Reads the form; every wrong field gets its own message. */
export function parsePriceForm(read: (field: PriceFormField) => string): ParsedPriceForm {
	const errors: PriceFormErrors = {};
	const text = (field: PriceFormField) => read(field).trim();
	const take = (field: PriceField | TokenField, result: number | string | null) => {
		if (typeof result !== 'string') return result;
		errors[field] = result;
		return null;
	};
	const model = text('model');
	const wrongModel = checkModel(model);
	if (wrongModel) errors.model = wrongModel;

	const prices = Object.fromEntries(
		PRICE_FIELDS.map((field) => [field, take(field, readPrice(text(field)))])
	) as Record<PriceField, number | null>;
	const longMinPromptTokens = take('longMinPromptTokens', readTokens(text('longMinPromptTokens')));
	const maxOutputTokens = take('maxOutputTokens', readTokens(text('maxOutputTokens')));

	const { inputPerMtok, outputPerMtok } = prices;
	if (inputPerMtok === null) errors.inputPerMtok ??= m.models_input_required();
	if (outputPerMtok === null) errors.outputPerMtok ??= m.models_output_required();
	// without an input price the long card does not exist, and the rest would be ignored
	const hasLong =
		longMinPromptTokens !== null || LONG_PRICE_FIELDS.some((field) => prices[field] !== null);
	if (hasLong && prices.longInputPerMtok === null) {
		errors.longInputPerMtok ??= m.models_long_input_required();
	}
	if (inputPerMtok === null || outputPerMtok === null || Object.keys(errors).length > 0) {
		return { ok: false, errors };
	}
	return {
		ok: true,
		input: {
			...prices,
			model,
			provider: text('provider') || null,
			inputPerMtok,
			outputPerMtok,
			longMinPromptTokens,
			maxOutputTokens
		}
	};
}

/** The stored price as field values, or an empty form. */
export function priceFormValues(model: string, price: EffectiveModelPrice | null): PriceFormValues {
	const show = (value: number | null | undefined) => (value == null ? '' : String(value));
	const numbers = [...PRICE_FIELDS, ...TOKEN_FIELDS].map((field) => [field, show(price?.[field])]);
	return { ...Object.fromEntries(numbers), model, provider: price?.provider ?? '' };
}

/** What the closed "Advanced" section holds. */
export function advancedSummary(values: PriceFormValues): string {
	const cache = values.cacheReadPerMtok.trim() || values.cacheWritePerMtok.trim();
	return [
		cache ? m.models_summary_own_cache() : m.models_summary_auto_cache(),
		values.longInputPerMtok.trim() ? m.models_summary_long() : m.models_summary_no_long()
	].join(', ');
}
