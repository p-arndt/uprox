/**
 * Context windows (input tokens) for the well-known model families, matched by
 * longest prefix like prices are. Unknown models have no entry and render as a
 * dash rather than a guess. Kept static because the providers do not expose the
 * window through the OpenAI-compatible model list.
 */
const CONTEXT_WINDOWS: ReadonlyArray<readonly [prefix: string, tokens: number]> = [
	['gpt-4.1', 1_047_576],
	['gpt-4o', 128_000],
	['gpt-4-turbo', 128_000],
	['gpt-3.5-turbo', 16_385],
	['o4-mini', 200_000],
	['o3', 200_000],
	['o1', 200_000],
	['claude-', 200_000],
	['gemini-2.5', 1_048_576],
	['gemini-1.5-pro', 2_097_152],
	['gemini-1.5-flash', 1_048_576]
];

// Longest first, so "gpt-4o-mini" style prefixes beat their shorter parents.
const SORTED = [...CONTEXT_WINDOWS].sort((a, b) => b[0].length - a[0].length);

/** The context window of a model, or null when its family is not listed. */
export function contextWindowFor(model: string): number | null {
	const m = model.toLowerCase();
	return SORTED.find(([prefix]) => m.startsWith(prefix))?.[1] ?? null;
}

/** A token count for the table: "128K", "1.05M", or "—" when unknown. */
export function formatContextWindow(tokens: number | null): string {
	if (tokens == null) return '—';
	if (tokens >= 1_000_000) {
		const millions = tokens / 1_000_000;
		return `${Number.isInteger(millions) ? millions : millions.toFixed(2)}M`;
	}
	return `${Math.round(tokens / 1000)}K`;
}
