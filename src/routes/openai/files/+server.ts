import { filesEndpoint } from '#lib/server/gateway/index.ts';

export const POST = filesEndpoint('azure', 'list');
export const GET = filesEndpoint('azure', 'list');
