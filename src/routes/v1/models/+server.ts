import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { authenticateGateway } from '$lib/server/gateway';
import { listGatewayModels } from '$lib/server/gateway-models';
import { audit } from '$lib/server/audit';

/**
 * OpenAI-compatible model listing. Aggregates models from every provider this
 * instance has credentials for, filtered by the token's policy.
 */
export const GET: RequestHandler = async (event) => {
	const auth = await authenticateGateway(event);
	if (!auth.ok) return auth.response;
	const { token, ip } = auth.auth;

	const models = await listGatewayModels(event, token);

	await audit({
		action: 'gateway.models',
		status: 'ok',
		serviceId: token.serviceId,
		tokenId: token.tokenId,
		statusCode: 200,
		ip,
		detail: `${models.length} models`
	});

	return json({
		object: 'list',
		data: models.map((m) => ({ id: m.id, object: 'model', owned_by: m.provider }))
	});
};
