import { filesEndpoint } from '#lib/server/gateway/index.ts';

export const POST = filesEndpoint('openai', 'list');
export const GET = filesEndpoint('openai', 'list');
