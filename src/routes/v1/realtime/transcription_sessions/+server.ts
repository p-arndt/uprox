import { gatewayEndpoint, ENDPOINTS } from '#lib/server/gateway/index.ts';

export const POST = gatewayEndpoint(ENDPOINTS.realtimeTranscriptionSessions);
