import { filesEndpoint } from '#lib/server/gateway/index.ts';

export const GET = filesEndpoint('azure', 'file');
export const DELETE = filesEndpoint('azure', 'file');
