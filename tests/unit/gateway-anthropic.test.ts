/**
 * Anthropic Messages passthrough (`proxyAnthropicToProvider`): routing and
 * refusal, upstream headers, usage extraction from buffered and streamed
 * responses, and the x-api-key / Bearer client authentication.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import type { ResolvedToken } from '$lib/server/tokens';
import { PROVIDERS } from '$lib/server/providers';

vi.mock('$lib/server/gateway/resolve-provider', () => ({ resolveRoutedProvider: vi.fn() }));
vi.mock('$lib/server/gateway/guards', () => ({
	checkAccess: vi.fn(),
	replayCached: vi.fn(),
	acquireUpstream: vi.fn()
}));
vi.mock('$lib/server/gateway/upstream', () => ({
	fetchUpstream: vi.fn(),
	readUpstreamText: vi.fn()
}));
vi.mock('$lib/server/gateway/stream', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/gateway/stream')>()),
	streamWithRecording: vi.fn()
}));
vi.mock('$lib/server/gateway/record-usage', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/gateway/record-usage')>()),
	recordCompletion: vi.fn()
}));
vi.mock('$lib/server/gateway/credentials', () => ({
	loadProviderCreds: vi.fn(),
	loadConfiguredProviders: vi.fn()
}));
vi.mock('$lib/server/tokens', () => ({ resolveToken: vi.fn() }));
vi.mock('$lib/server/audit', () => ({ audit: vi.fn() }));

const { resolveRoutedProvider } = await import('$lib/server/gateway/resolve-provider');
const { checkAccess, acquireUpstream } = await import('$lib/server/gateway/guards');
const { fetchUpstream, readUpstreamText } = await import('$lib/server/gateway/upstream');
const { streamWithRecording, tapSseStream } = await import('$lib/server/gateway/stream');
const { recordCompletion, usageFromText, anthropicUsageExtractor } =
	await import('$lib/server/gateway/record-usage');
const { resolveToken } = await import('$lib/server/tokens');
const { authenticateGateway } = await import('$lib/server/gateway/authenticate');
const { proxyAnthropicToProvider } = await import('$lib/server/gateway/pipeline');
const { anthropicEndpoint, ANTHROPIC_ENDPOINTS } = await import('$lib/server/gateway/endpoints');
const { anthropicEnvelope } = await import('$lib/server/gateway/envelope');

const anthropic = PROVIDERS.anthropic;

function makeToken(): ResolvedToken {
	return {
		tokenId: 'tok-1',
		serviceId: 'svc-1',
		serviceName: 'Service',
		scopes: [],
		providerSecretId: 'secret-1',
		effective: { cacheTtlSeconds: 0, preferredProvider: null } as ResolvedToken['effective']
	};
}

function makeEvent(headers: Record<string, string> = {}, url = 'https://gw.test/v1/messages') {
	return {
		request: new Request(url, { method: 'POST', headers }),
		url: new URL(url),
		getClientAddress: () => '10.0.0.1'
	} as unknown as RequestEvent;
}

const auth = { token: makeToken(), ip: '10.0.0.1' };
const messagesBody = {
	model: 'claude-sonnet-4-5',
	max_tokens: 16,
	messages: [{ role: 'user', content: 'hi' }]
};

function makeGrant() {
	return { apiKey: 'sk-ant-real', baseUrl: 'https://api.anthropic.com/v1', release: vi.fn() };
}
let grant: ReturnType<typeof makeGrant>;

beforeEach(() => {
	vi.clearAllMocks();
	grant = makeGrant();
	vi.mocked(resolveRoutedProvider).mockResolvedValue(anthropic);
	vi.mocked(checkAccess).mockResolvedValue(null);
	vi.mocked(acquireUpstream).mockResolvedValue(grant);
	vi.mocked(streamWithRecording).mockReturnValue(new Response('streamed'));
	vi.mocked(recordCompletion).mockResolvedValue(undefined);
});

/** Make the upstream fetch succeed with this response and buffered text. */
function upstreamReturns(upstream: Response, text: string) {
	vi.mocked(fetchUpstream).mockResolvedValue({ ok: true, upstream });
	vi.mocked(readUpstreamText).mockResolvedValue(text);
}

/** The init (headers, body) the pipeline handed to fetchUpstream. */
function upstreamInit(): RequestInit {
	return vi.mocked(fetchUpstream).mock.calls[0]?.[4] as RequestInit;
}

function messagesOpts(overrides: Partial<Parameters<typeof proxyAnthropicToProvider>[1]> = {}) {
	return {
		auth,
		scope: 'chat' as const,
		model: 'claude-sonnet-4-5',
		path: '/messages',
		body: messagesBody,
		stream: false,
		...overrides
	};
}

const SSE_STREAM = [
	'event: message_start',
	'data: {"type":"message_start","message":{"usage":{"input_tokens":25,"cache_creation_input_tokens":0,"cache_read_input_tokens":40,"output_tokens":1}}}',
	'',
	'event: content_block_delta',
	'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"hi"}}',
	'',
	'event: message_delta',
	'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":17}}',
	'',
	'event: message_stop',
	'data: {"type":"message_stop"}',
	'',
	''
].join('\n');

describe('routing', () => {
	it('sends a claude model to the Anthropic provider at /messages', async () => {
		upstreamReturns(new Response('{}', { headers: { 'content-type': 'application/json' } }), '{}');
		const res = await proxyAnthropicToProvider(makeEvent(), messagesOpts());
		expect(res.status).toBe(200);
		expect(vi.mocked(resolveRoutedProvider).mock.calls[0]?.[1]).toBeUndefined();
		const [, provider, g, url] = vi.mocked(fetchUpstream).mock.calls[0] ?? [];
		expect(provider).toBe(anthropic);
		expect(g).toBe(grant);
		expect(url).toBe('https://api.anthropic.com/v1/messages');
	});

	it('routes count_tokens to /messages/count_tokens', async () => {
		upstreamReturns(new Response('{"input_tokens":12}'), '{"input_tokens":12}');
		await proxyAnthropicToProvider(
			makeEvent({}, 'https://gw.test/v1/messages/count_tokens'),
			messagesOpts({ path: '/messages/count_tokens' })
		);
		expect(vi.mocked(fetchUpstream).mock.calls[0]?.[3]).toBe(
			'https://api.anthropic.com/v1/messages/count_tokens'
		);
	});

	it('refuses a non-Anthropic model before any routing or upstream call', async () => {
		const res = await proxyAnthropicToProvider(
			makeEvent(),
			messagesOpts({ model: 'gpt-4o', body: { ...messagesBody, model: 'gpt-4o' } })
		);
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({
			type: 'error',
			error: {
				type: 'invalid_request_error',
				message: 'model gpt-4o is not served by an Anthropic provider; use /v1/chat/completions'
			}
		});
		expect(resolveRoutedProvider).not.toHaveBeenCalled();
		expect(fetchUpstream).not.toHaveBeenCalled();
	});

	it('refuses a claude-named model that would fall through to Azure', async () => {
		vi.mocked(resolveRoutedProvider).mockResolvedValue(PROVIDERS.azure);
		const res = await proxyAnthropicToProvider(makeEvent(), messagesOpts());
		expect(res.status).toBe(400);
		expect(fetchUpstream).not.toHaveBeenCalled();
	});
});

describe('upstream headers and body', () => {
	it('sends the provider key as x-api-key and never the client uprox key', async () => {
		upstreamReturns(new Response('{}'), '{}');
		await proxyAnthropicToProvider(
			makeEvent({
				'x-api-key': 'uprox-client-key',
				authorization: 'Bearer uprox-client-key',
				'anthropic-version': '2024-10-22',
				'anthropic-beta': 'prompt-caching-2024-07-31'
			}),
			messagesOpts()
		);
		const headers = new Headers(upstreamInit().headers as Record<string, string>);
		expect(headers.get('x-api-key')).toBe('sk-ant-real');
		expect(headers.get('authorization')).toBeNull();
		expect(headers.get('anthropic-version')).toBe('2024-10-22');
		expect(headers.get('anthropic-beta')).toBe('prompt-caching-2024-07-31');
		expect(JSON.stringify(upstreamInit().headers)).not.toContain('uprox-client-key');
	});

	it('defaults anthropic-version and omits anthropic-beta when the client sends neither', async () => {
		upstreamReturns(new Response('{}'), '{}');
		await proxyAnthropicToProvider(makeEvent(), messagesOpts());
		const headers = new Headers(upstreamInit().headers as Record<string, string>);
		expect(headers.get('anthropic-version')).toBe('2023-06-01');
		expect(headers.get('anthropic-beta')).toBeNull();
	});

	it('forwards the body unchanged', async () => {
		upstreamReturns(new Response('{}'), '{}');
		await proxyAnthropicToProvider(makeEvent(), messagesOpts());
		expect(JSON.parse(upstreamInit().body as string)).toEqual(messagesBody);
	});
});

describe('usage', () => {
	it('records cost from a buffered response, folding cache tokens into input', async () => {
		const text = JSON.stringify({
			type: 'message',
			usage: {
				input_tokens: 10,
				output_tokens: 5,
				cache_creation_input_tokens: 100,
				cache_read_input_tokens: 200
			}
		});
		upstreamReturns(new Response(text, { headers: { 'content-type': 'application/json' } }), text);
		await proxyAnthropicToProvider(makeEvent(), messagesOpts());
		expect(recordCompletion).toHaveBeenCalledTimes(1);
		expect(vi.mocked(recordCompletion).mock.calls[0]?.[1].usage).toEqual({
			input: 310,
			output: 5,
			cacheRead: 200,
			cacheWrite: 100
		});
	});

	it('records no usage for a count_tokens response', async () => {
		const text = '{"input_tokens":12}';
		upstreamReturns(new Response(text), text);
		await proxyAnthropicToProvider(
			makeEvent({}, 'https://gw.test/v1/messages/count_tokens'),
			messagesOpts({ path: '/messages/count_tokens' })
		);
		expect(vi.mocked(recordCompletion).mock.calls[0]?.[1].usage).toBeNull();
		expect(usageFromText(text, anthropicUsageExtractor)).toBeNull();
	});

	it('reads streamed usage from message_start and message_delta', async () => {
		const upstream = new Response(SSE_STREAM, {
			headers: { 'content-type': 'text/event-stream' }
		});
		vi.mocked(fetchUpstream).mockResolvedValue({ ok: true, upstream });
		await proxyAnthropicToProvider(makeEvent(), messagesOpts({ stream: true }));

		expect(streamWithRecording).toHaveBeenCalledTimes(1);
		const recording = vi.mocked(streamWithRecording).mock.calls[0]?.[1];
		if (!recording) throw new Error('streamWithRecording was not called');
		const tap = tapSseStream(recording.source, recording.extract, { keepRaw: false });
		await new Response(tap.stream).text();
		expect((await tap.done).usage).toEqual({
			input: 65,
			output: 17,
			cacheRead: 40,
			cacheWrite: 0
		});
	});
});

describe('authentication', () => {
	beforeEach(() => {
		vi.mocked(resolveToken).mockResolvedValue(makeToken());
	});

	it('accepts the uprox key as x-api-key', async () => {
		const result = await authenticateGateway(
			makeEvent({ 'x-api-key': 'uprox-key' }),
			anthropicEnvelope
		);
		expect(result.ok).toBe(true);
		expect(resolveToken).toHaveBeenCalledWith('uprox-key');
	});

	it('accepts the uprox key as Authorization: Bearer', async () => {
		const result = await authenticateGateway(
			makeEvent({ authorization: 'Bearer uprox-key' }),
			anthropicEnvelope
		);
		expect(result.ok).toBe(true);
		expect(resolveToken).toHaveBeenCalledWith('uprox-key');
	});

	it('answers a missing key in the Anthropic error shape', async () => {
		const result = await authenticateGateway(makeEvent(), anthropicEnvelope);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.response.status).toBe(401);
		expect(await result.response.json()).toEqual({
			type: 'error',
			error: { type: 'authentication_error', message: 'Missing API key' }
		});
	});
});

describe('anthropicEndpoint', () => {
	beforeEach(() => {
		vi.mocked(resolveToken).mockResolvedValue(makeToken());
	});

	it('answers a body without a model in the Anthropic error shape', async () => {
		const handler = anthropicEndpoint(ANTHROPIC_ENDPOINTS.messages);
		const event = makeEvent({ 'x-api-key': 'uprox-key', 'content-type': 'application/json' });
		const withBody = {
			...event,
			request: new Request(event.url, {
				method: 'POST',
				headers: { 'x-api-key': 'uprox-key' },
				body: JSON.stringify({ max_tokens: 1 })
			})
		} as RequestEvent;
		const res = await handler(withBody as Parameters<typeof handler>[0]);
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({
			type: 'error',
			error: { type: 'invalid_request_error', message: 'Missing required field: model' }
		});
	});

	it('only lets /messages stream', () => {
		expect(ANTHROPIC_ENDPOINTS.messages.streamable).toBe(true);
		expect(ANTHROPIC_ENDPOINTS.countTokens.streamable).toBe(false);
	});
});
