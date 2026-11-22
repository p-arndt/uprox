import { filesEndpoint } from '#lib/server/gateway/index.ts';

export const GET = filesEndpoint('openai', 'file');
export const DELETE = filesEndpoint('openai', 'file');
