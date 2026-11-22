import { gatewayEndpoint, ENDPOINTS, azureStyle } from '#lib/server/gateway/index.ts';

export const POST = gatewayEndpoint(azureStyle(ENDPOINTS.audioTranscriptions));
