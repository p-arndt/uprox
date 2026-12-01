/** LiteLLM-compatible `/v1/model/info`: the token's catalog with per-token USD prices. */
import { describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('$lib/server/audit', () => ({ audit: vi.fn() }));
vi.mock('$lib/server/gateway', () => ({
	authenticateGateway: async () => ({
		ok: true,
		auth: { token: { serviceId: 's', tokenId: 't' }, ip: '127.0.0.1' }
	})
}));
vi.mock('$lib/server/gateway-models', () => ({
	listGatewayModels: async () => [
		{ id: 'gpt-6.1-terra-2026-10-01', provider: 'azure' },
		{ id: 'my-finetune', provider: 'openai' }
	]
}));
vi.mock('$lib/server/pricing', () => ({
	// a prefix key, as the default price list uses: matched by resolvePrice
	getEffectivePriceMap: async () => ({ 'gpt-6.1-terra': { in: 2, out: 8, cacheRead: 0.2 } })
}));

const { GET } = await import('../../src/routes/v1/model/info/+server');

describe('GET /v1/model/info', () => {
	it('lists every model with its resolved price per token, null when unpriced', async () => {
		const request = new Request('https://gw.test/v1/model/info');
		const res = await GET({ request } as unknown as Parameters<typeof GET>[0] & RequestEvent);
		const body = (await res.json()) as {
			data: { model_name: string; model_info: Record<string, unknown> }[];
		};

		expect(body.data.map((d) => d.model_name)).toEqual(['gpt-6.1-terra-2026-10-01', 'my-finetune']);
		expect(body.data[0]?.model_info).toEqual({
			key: 'gpt-6.1-terra-2026-10-01',
			litellm_provider: 'azure',
			input_cost_per_token: 2e-6,
			output_cost_per_token: 8e-6,
			cache_read_input_token_cost: 2e-7,
			cache_creation_input_token_cost: null
		});
		expect(body.data[1]?.model_info.input_cost_per_token).toBeNull();
	});
});
