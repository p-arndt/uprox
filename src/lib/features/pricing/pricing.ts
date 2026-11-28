/** Client-safe pricing constants shared by the Models catalog and the usage pages. */

/**
 * Prompt size at which a request flips to a model's long-context rate card.
 * Defined here rather than in the server price module so the dashboard can label
 * the tier without pulling server code into the client bundle; the cost
 * calculation imports this same constant.
 */
export const LONG_CONTEXT_MIN_PROMPT_TOKENS = 272_000;

/** A long-card threshold as a compact label, e.g. 272_000 → "272k", 100_001 → "100k". */
export function longThresholdLabel(minPromptTokens: number | null = null): string {
	return `${Math.round((minPromptTokens ?? LONG_CONTEXT_MIN_PROMPT_TOKENS) / 1000)}k`;
}

/** Best-effort provider id from a model name, for rows without an explicit one. */
export function inferProviderId(model: string): string | null {
	const m = model.toLowerCase();
	if (m.startsWith('claude')) return 'anthropic';
	if (m.startsWith('gpt') || /^o\d/.test(m)) return 'openai';
	return null;
}
