/** Which models a connect snippet can name, and which one it starts with. */

export interface AliasOption {
	name: string;
	/** "model" or "connection-slug/model", tried in order */
	targets: string[];
}

const NOT_TEXT =
	/embed|dall-e|whisper|transcri|tts|imagen|image|audio|realtime|moderation|rerank|sora|veo-/i;

/** Names say nothing certain about a model, so an unknown one counts as a text model. */
export const isTextModel = (model: string): boolean => !NOT_TEXT.test(model);

/** Distinct text models by name. */
export const textModels = (names: readonly string[]): string[] =>
	[...new Set(names)].filter(isTextModel).sort((a, b) => a.localeCompare(b));

/** The first target decides: later ones only answer when it fails. */
export function isClaudeModel(name: string, aliases: readonly AliasOption[] = []): boolean {
	const target = aliases.find((a) => a.name === name)?.targets[0] ?? name;
	return /claude/i.test(target);
}

/** The cheapest priced model; the first by name when none has a price. */
export function cheapest(
	models: readonly string[],
	priceOf: (model: string) => number | null
): string | null {
	let best: { model: string; price: number } | null = null;
	for (const model of models) {
		const price = priceOf(model);
		if (price !== null && (!best || price < best.price)) best = { model, price };
	}
	return best?.model ?? models[0] ?? null;
}

/** "azure-eu/gpt-5.4" without the slug, but "meta-llama/llama-4" as it is. */
export function bareName(model: string, slugs: ReadonlySet<string>): string {
	const slash = model.indexOf('/');
	return slash > 0 && slugs.has(model.slice(0, slash)) ? model.slice(slash + 1) : model;
}
