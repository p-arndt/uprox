import { anthropicEndpoint, ANTHROPIC_ENDPOINTS } from '$lib/server/gateway';

export const POST = anthropicEndpoint(ANTHROPIC_ENDPOINTS.countTokens);
