/** Client-safe types and rules of the connection forms and the connection table. */
import type { ConnectionTest, GatewayResult } from '#lib/server/gateway-client.ts';

/** What a form needs to know about a provider; `PROVIDERS` entries fit as they are. */
export interface ProviderInfo {
	id: string;
	label: string;
	/** each connection brings its own address */
	requiresEndpoint?: boolean;
	/** works without a credential; when there is one it is a user and a password */
	optionalAuth?: boolean;
	allowsHttp?: boolean;
	configurableResponses?: boolean;
}

export interface ExistingConnection {
	provider: string;
	label: string;
	slug: string;
}

/** What a connect flow ended with. `models` is null when the test gave no number. */
export interface ConnectedResult {
	id: string;
	slug: string;
	label: string;
	tested: boolean;
	models: number | null;
}

export type TestOutcome =
	| { status: 'ok'; models: number | null }
	| { status: 'failed'; message: string }
	/** the gateway could not run the test, which says nothing about the connection */
	| { status: 'untested'; reason: string };

export function testOutcome(result: GatewayResult<ConnectionTest>): TestOutcome {
	if (result.status === 'unavailable') return { status: 'untested', reason: result.reason };
	if (result.status === 'not_found') {
		return { status: 'untested', reason: 'The gateway has not loaded this connection yet' };
	}
	return result.data.ok
		? { status: 'ok', models: result.data.models }
		: { status: 'failed', message: result.data.message };
}

export function modelCountText(count: number): string {
	return `${count.toLocaleString('en-US')} ${count === 1 ? 'model' : 'models'}`;
}

/**
 * The slug the server derives from a label, to preview it while typing. The
 * server's own function cannot be imported here; a test keeps the two equal.
 */
export function slugFromLabel(label: string): string {
	return label
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+/, '')
		.slice(0, 63)
		.replace(/-+$/, '');
}

/** The provider's name, numbered when its slug is already in use. */
export function defaultLabel(provider: ProviderInfo, existing: readonly ExistingConnection[]) {
	const base = provider.id === 'custom' ? 'Custom' : provider.label;
	const taken = new Set(existing.map((c) => c.slug));
	let label = base;
	for (let n = 2; taken.has(slugFromLabel(label)); n++) label = `${base} ${n}`;
	return label;
}

export function addressHint(provider: string): string {
	switch (provider) {
		case 'azure':
			return 'The endpoint of your Azure resource. Models are called by their deployment name.';
		case 'ollama':
			return 'For example http://ollama:11434';
		default:
			return 'The base URL of an OpenAI-compatible API, including its path, such as /v1.';
	}
}

/** What to have at hand, for the provider list. */
export function requirementText(provider: ProviderInfo): string {
	if (!provider.requiresEndpoint) return 'API key';
	return provider.optionalAuth ? 'Address' : 'Address and API key';
}

export function addressError(provider: ProviderInfo, address: string): string | null {
	const value = address.trim();
	if (!provider.requiresEndpoint) return null;
	if (!value) return 'Enter the address';
	const protocols = provider.allowsHttp ? ['https:', 'http:'] : ['https:'];
	if (!URL.canParse(value) || !protocols.includes(new URL(value).protocol)) {
		return provider.allowsHttp
			? 'Enter a full address that starts with https:// or http://'
			: 'Enter a full address that starts with https://';
	}
	return null;
}

export function addressHost(address: string): string {
	return URL.canParse(address) ? new URL(address).host : address;
}

/** Whether the stored key would go to another server, so it has to be entered again. */
export function movesHost(current: string | null, next: string): boolean {
	const value = next.trim();
	if (!URL.canParse(value)) return false;
	return !current || new URL(value).origin !== new URL(current).origin;
}

/** The first alias that names the connection; it keeps the slug from changing. */
export function aliasUsing(
	slug: string,
	aliases: readonly { name: string; targets: readonly string[] }[]
): string | null {
	return aliases.find((a) => a.targets.some((t) => t.startsWith(`${slug}/`)))?.name ?? null;
}
