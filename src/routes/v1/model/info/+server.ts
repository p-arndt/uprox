import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { authenticateGateway } from '$lib/server/gateway';
import { listGatewayModels } from '$lib/server/gateway-models';
import { getEffectivePriceMap } from '$lib/server/pricing';
import { resolvePrice } from '$lib/server/providers';
import { audit } from '$lib/server/audit';

/** USD per 1M tokens → USD per token (LiteLLM's unit), without float noise; null stays null. */
const perToken = (perMtok: number | undefined) =>
	perMtok == null ? null : Number((perMtok / 1e6).toPrecision(12));

/**
 * LiteLLM-compatible `/model/info`: the token's model catalog (same as
 * `/v1/models`) with the price uprox bills each model at, so clients that read
 * LiteLLM prices (cost dashboards, other gateways) can price usage like uprox
 * does. Prices are the standard rate card in USD per token; a model without a
 * price has null costs. The long-context card is not part of LiteLLM's shape.
 */
export const GET: RequestHandler = async (event) => {
	const auth = await authenticateGateway(event);
	if (!auth.ok) return auth.response;
	const { token, ip } = auth.auth;

	const [models, prices] = await Promise.all([
		listGatewayModels(event, token),
		getEffectivePriceMap()
	]);

	await audit({
		action: 'gateway.model_info',
		status: 'ok',
		serviceId: token.serviceId,
		tokenId: token.tokenId,
		statusCode: 200,
		ip,
		detail: `${models.length} models`
	});

	return json({
		data: models.map((m) => {
			const p = resolvePrice(prices, m.id);
			return {
				model_name: m.id,
				litellm_params: { model: m.id },
				model_info: {
					key: m.id,
					litellm_provider: m.provider,
					input_cost_per_token: perToken(p?.in),
					output_cost_per_token: perToken(p?.out),
					cache_read_input_token_cost: perToken(p?.cacheRead),
					cache_creation_input_token_cost: perToken(p?.cacheWrite)
				}
			};
		})
	});
};
