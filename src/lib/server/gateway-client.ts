/**
 * Client for the Go gateway's internal API. The gateway is a separate process
 * that may be restarting, so every call resolves to a result instead of throwing.
 * Nothing here checks permissions: load the token or project through its own
 * module first.
 */
import { ORIGIN, INTERNAL_SECRET, GATEWAY_INTERNAL_URL } from '$app/env/private';
import { PUBLIC_GATEWAY_URL } from '$app/env/public';
import { m } from '#lib/paraglide/messages.js';

const DEFAULT_URL = 'http://127.0.0.1:8081';
/** A page waits for these answers. */
const READ_TIMEOUT_MS = 3_000;
/** The gateway calls the provider in between. */
const TEST_TIMEOUT_MS = 20_000;

export type GatewayResult<T> =
	| { status: 'ok'; data: T }
	/** the gateway does not know the id, possibly because it was just created */
	| { status: 'not_found' }
	/** `reason` is safe to show */
	| { status: 'unavailable'; reason: string };

export type LimitLevel = 'organization' | 'team' | 'project' | 'token';

/** The level a value comes from. */
export interface LimitSource {
	scope: LimitLevel;
	id: string;
	name: string;
}

/** The combined limits, as computed by gateway/internal/limits. */
export interface EffectiveLimits {
	/** null = no level sets one */
	requestsPerMinute: { value: number; source: LimitSource } | null;
	/** 0 seconds = switched off */
	cache: { seconds: number; source: LimitSource } | null;
	budgets: { window: 'day' | 'month'; limitUsd: number; source: LimitSource }[];
	/** all apply together; an empty list allows nothing */
	connectionRestrictions: { connectionIds: string[]; source: LimitSource }[];
	modelRestrictions: { models: string[]; source: LimitSource }[];
}

export async function tokenEffectiveLimits(id: string): Promise<GatewayResult<EffectiveLimits>> {
	return call(`/internal/tokens/${encodeURIComponent(id)}/effective`, isEffectiveLimits);
}

export async function projectEffectiveLimits(id: string): Promise<GatewayResult<EffectiveLimits>> {
	return call(`/internal/projects/${encodeURIComponent(id)}/effective`, isEffectiveLimits);
}

export type ConnectionTest = { ok: true; models: number | null } | { ok: false; message: string };

export async function testGatewayConnection(id: string): Promise<GatewayResult<ConnectionTest>> {
	return call(`/internal/connections/${encodeURIComponent(id)}/test`, readConnectionTest, {
		method: 'POST',
		timeoutMs: TEST_TIMEOUT_MS
	});
}

/** The models each connection listed most recently, keyed by connection id. */
export type GatewayModels = Record<string, string[]>;

export async function gatewayModels(): Promise<GatewayResult<GatewayModels>> {
	return call('/internal/models', readModels);
}

/**
 * The address clients use, without a trailing slash; append "/v1". `origin` is
 * the console's own, for a setup where neither variable is set.
 */
export function publicGatewayUrl(origin: string): string {
	const url = PUBLIC_GATEWAY_URL?.trim() || ORIGIN?.trim() || origin;
	return url.replace(/\/+$/, '').replace(/\/v1$/, '');
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads a body, or returns undefined when it is not the expected shape. */
type Reader<T> = (body: unknown) => T | undefined;

const isEffectiveLimits: Reader<EffectiveLimits> = (body) =>
	isObject(body) &&
	Array.isArray(body.budgets) &&
	Array.isArray(body.connectionRestrictions) &&
	Array.isArray(body.modelRestrictions)
		? (body as unknown as EffectiveLimits)
		: undefined;

const readConnectionTest: Reader<ConnectionTest> = (body) => {
	if (!isObject(body) || typeof body.ok !== 'boolean') return undefined;
	if (body.ok) return { ok: true, models: Array.isArray(body.models) ? body.models.length : null };
	return {
		ok: false,
		message: typeof body.error === 'string' ? body.error : m.connections_provider_rejected()
	};
};

const readModels: Reader<GatewayModels> = (body) => {
	if (!isObject(body) || !Array.isArray(body.connections)) return undefined;
	const out: GatewayModels = {};
	for (const c of body.connections) {
		if (!isObject(c) || typeof c.id !== 'string' || !Array.isArray(c.models)) return undefined;
		out[c.id] = c.models.filter((m) => typeof m === 'string');
	}
	return out;
};

async function call<T>(
	path: string,
	read: Reader<T>,
	{
		method = 'GET',
		timeoutMs = READ_TIMEOUT_MS
	}: { method?: 'GET' | 'POST'; timeoutMs?: number } = {}
): Promise<GatewayResult<T>> {
	const secret = INTERNAL_SECRET?.trim();
	if (!secret) return unavailable(m.connections_gateway_no_secret());
	const base = (GATEWAY_INTERNAL_URL?.trim() || DEFAULT_URL).replace(/\/+$/, '');
	try {
		const res = await fetch(base + path, {
			method,
			headers: { authorization: `Bearer ${secret}`, accept: 'application/json' },
			// a redirect would carry the secret to an address nobody configured
			redirect: 'error',
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (res.status === 404) return { status: 'not_found' };
		if (res.status === 401 || res.status === 403) {
			return unavailable(m.connections_gateway_rejected_secret());
		}
		if (!res.ok) return unavailable(m.connections_gateway_status({ status: res.status }));
		const data = read(await res.json());
		return data === undefined
			? unavailable(m.connections_gateway_unknown_format())
			: { status: 'ok', data };
	} catch (err) {
		const timedOut = err instanceof Error && err.name === 'TimeoutError';
		return unavailable(
			timedOut ? m.connections_gateway_timeout() : m.connections_gateway_unreachable()
		);
	}
}

const unavailable = (reason: string) => ({ status: 'unavailable', reason }) as const;
