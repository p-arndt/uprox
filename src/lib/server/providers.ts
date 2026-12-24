/** The upstream kinds a connection can point to. How they are called lives in the gateway. */
export {
	DEFAULT_MODEL_PRICES,
	LONG_CONTEXT_MIN_PROMPT_TOKENS,
	contextTierForPromptTokens,
	costFromPrice,
	resolvePrice,
	tierForPromptTokens,
	type ContextTier,
	type ModelPrice
} from '#lib/server/model-prices.ts';

export interface ProviderDef {
	id: string;
	label: string;
	/** lower-case model name prefixes that belong to this provider */
	modelPrefixes: string[];
	/** each connection brings its own base URL */
	requiresEndpoint?: boolean;
	/** works without a credential */
	optionalAuth?: boolean;
	/** often runs on a private network without TLS, so http is acceptable */
	allowsHttp?: boolean;
	/** the operator can mark a connection as implementing /responses itself */
	configurableResponses?: boolean;
}

const OPENAI_MODEL_PREFIXES = [
	'gpt-',
	'o1',
	'o3',
	'o4',
	'chatgpt',
	'text-embedding-',
	'dall-e',
	'whisper'
];

const PROVIDER_DEFS = {
	openai: { id: 'openai', label: 'OpenAI', modelPrefixes: OPENAI_MODEL_PREFIXES },
	anthropic: { id: 'anthropic', label: 'Anthropic', modelPrefixes: ['claude-'] },
	gemini: { id: 'gemini', label: 'Google Gemini', modelPrefixes: ['gemini-', 'gemma-'] },
	azure: {
		id: 'azure',
		label: 'Azure OpenAI',
		modelPrefixes: OPENAI_MODEL_PREFIXES,
		requiresEndpoint: true
	},
	ollama: {
		id: 'ollama',
		label: 'Ollama',
		modelPrefixes: [],
		requiresEndpoint: true,
		optionalAuth: true,
		allowsHttp: true,
		configurableResponses: true
	},
	custom: {
		id: 'custom',
		label: 'Custom (OpenAI-compatible)',
		modelPrefixes: [],
		requiresEndpoint: true,
		allowsHttp: true,
		configurableResponses: true
	}
} satisfies Record<string, ProviderDef>;

// Known keys resolve to a definite definition; lookups by an arbitrary string may miss.
export const PROVIDERS: Record<string, ProviderDef> & typeof PROVIDER_DEFS = PROVIDER_DEFS;

export const PROVIDER_IDS = Object.keys(PROVIDERS);

/** The provider registered under `id`, or undefined for an unknown (or inherited) key. */
export function getProvider(id: string): ProviderDef | undefined {
	return Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : undefined;
}

/**
 * The provider a model name belongs to by prefix, to label prices. OpenAI and
 * Azure share their prefixes; OpenAI wins because it is declared first.
 */
export function providerForModel(model: string | undefined): ProviderDef | null {
	if (!model) return null;
	const m = model.toLowerCase();
	return (
		Object.values(PROVIDERS).find((def) => def.modelPrefixes.some((p) => m.startsWith(p))) ?? null
	);
}
