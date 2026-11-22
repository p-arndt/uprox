import { gatewayEndpoint, ENDPOINTS, azureDeployment } from '#lib/server/gateway/index.ts';

export const POST = gatewayEndpoint(azureDeployment(ENDPOINTS.audioTranscriptions));
