/** Who makes a model, as far as its name or its provider tells. */
export type Brand = 'claude' | 'openai' | 'gemini' | 'meta' | 'other';

export const BRAND_LABELS: Record<Brand, string | null> = {
	claude: 'Anthropic',
	openai: 'OpenAI',
	gemini: 'Google',
	meta: 'Meta',
	other: null
};

const PATTERNS: [Exclude<Brand, 'other'>, RegExp][] = [
	['claude', /claude|anthropic/],
	['openai', /gpt|openai|azure|dall-e|whisper|text-embedding|(^|[/.:])o\d/],
	['gemini', /gemini|gemma|google/],
	// "ollama" runs models of any maker
	['meta', /(^|[^o])llama|(^|[/.:])meta/]
];

/** For a model name, an alias target such as "azure/gpt-5", or a provider id. */
export function brandOf(name: string | null | undefined): Brand {
	const text = name?.toLowerCase() ?? '';
	return PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
}
