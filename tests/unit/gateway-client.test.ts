import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
const publicEnv = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock('$app/env/private', () => ({
	get ORIGIN() {
		return env.ORIGIN;
	},
	get INTERNAL_SECRET() {
		return env.INTERNAL_SECRET;
	},
	get GATEWAY_INTERNAL_URL() {
		return env.GATEWAY_INTERNAL_URL;
	}
}));
vi.mock('$app/env/public', () => ({
	get PUBLIC_GATEWAY_URL() {
		return publicEnv.PUBLIC_GATEWAY_URL;
	}
}));

import {
	publicGatewayUrl,
	testGatewayConnection,
	tokenEffectiveLimits
} from '#lib/server/gateway-client.ts';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	for (const e of [env, publicEnv]) for (const key of Object.keys(e)) delete e[key];
	env.INTERNAL_SECRET = 'shh';
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const limits = {
	requestsPerMinute: null,
	cache: null,
	budgets: [],
	connectionRestrictions: [],
	modelRestrictions: []
};

describe('internal calls', () => {
	it('sends the secret to the default address and returns the limits', async () => {
		fetchMock.mockResolvedValue(Response.json(limits));
		expect(await tokenEffectiveLimits('t1')).toEqual({ status: 'ok', data: limits });
		expect(fetchMock).toHaveBeenCalledWith(
			'http://127.0.0.1:8081/internal/tokens/t1/effective',
			expect.objectContaining({
				redirect: 'error',
				headers: expect.objectContaining({ authorization: 'Bearer shh' })
			})
		);
	});

	it('does not call out without a secret', async () => {
		env.INTERNAL_SECRET = '';
		expect(await tokenEffectiveLimits('t1')).toMatchObject({ status: 'unavailable' });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each([
		[404, 'not_found'],
		[401, 'unavailable'],
		[500, 'unavailable']
	])('maps HTTP %i to %s', async (status, expected) => {
		fetchMock.mockResolvedValue(new Response('{}', { status }));
		expect((await tokenEffectiveLimits('t1')).status).toBe(expected);
	});

	it('degrades on network errors and unknown bodies', async () => {
		fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
		expect((await tokenEffectiveLimits('t1')).status).toBe('unavailable');
		fetchMock.mockResolvedValueOnce(new Response('<html>'));
		expect((await tokenEffectiveLimits('t1')).status).toBe('unavailable');
		fetchMock.mockResolvedValueOnce(Response.json({ budgets: null }));
		expect((await tokenEffectiveLimits('t1')).status).toBe('unavailable');
	});

	it('reports a failed connection test as an answer, not an outage', async () => {
		fetchMock.mockResolvedValue(Response.json({ ok: false, error: 'invalid key' }));
		expect(await testGatewayConnection('c1')).toEqual({
			status: 'ok',
			data: { ok: false, message: 'invalid key' }
		});
	});
});

it('publicGatewayUrl falls back to ORIGIN, then to the request', () => {
	expect(publicGatewayUrl('http://localhost:5173')).toBe('http://localhost:5173');
	env.ORIGIN = 'https://uprox.example.com';
	expect(publicGatewayUrl('http://localhost:5173')).toBe('https://uprox.example.com');
	publicEnv.PUBLIC_GATEWAY_URL = 'https://llm.example.com/v1/';
	expect(publicGatewayUrl('http://localhost:5173')).toBe('https://llm.example.com');
});
