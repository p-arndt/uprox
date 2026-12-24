/**
 * A stand-in for a model provider, so no test depends on the internet. The path
 * prefix picks the behaviour, so that one process serves several connections:
 * `/v1` speaks Chat Completions, `/native/v1` also the Responses API, and
 * `/broken/v1` lists its models but fails every request.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { MOCK_PORT } from './env';
import { CHAT_MODEL, MOCK_KEY, NATIVE_MODEL, REPLY } from './mock';

// Large enough that one request of a priced model costs more than a cent.
const INPUT_TOKENS = 100_000;
const OUTPUT_TOKENS = 1_000;

function sendJson(res: ServerResponse, status: number, body: unknown) {
	res.writeHead(status, { 'content-type': 'application/json' });
	res.end(JSON.stringify(body));
}

function openStream(res: ServerResponse) {
	res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
}

async function readJson(req: IncomingMessage): Promise<{ model?: string; stream?: boolean }> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	return JSON.parse(Buffer.concat(chunks).toString('utf8')) as { model?: string; stream?: boolean };
}

function chat(res: ServerResponse, model: string, stream: boolean) {
	const usage = {
		prompt_tokens: INPUT_TOKENS,
		completion_tokens: OUTPUT_TOKENS,
		total_tokens: INPUT_TOKENS + OUTPUT_TOKENS
	};
	const base = { id: 'chatcmpl-mock', created: Math.floor(Date.now() / 1000), model };
	if (!stream) {
		return sendJson(res, 200, {
			...base,
			object: 'chat.completion',
			choices: [
				{ index: 0, message: { role: 'assistant', content: REPLY }, finish_reason: 'stop' }
			],
			usage
		});
	}
	const chunk = (delta: object, finish: string | null) => ({
		...base,
		object: 'chat.completion.chunk',
		choices: [{ index: 0, delta, finish_reason: finish }]
	});
	openStream(res);
	for (const event of [
		chunk({ role: 'assistant', content: '' }, null),
		chunk({ content: REPLY }, null),
		chunk({}, 'stop'),
		{ ...base, object: 'chat.completion.chunk', choices: [], usage }
	]) {
		res.write(`data: ${JSON.stringify(event)}\n\n`);
	}
	res.end('data: [DONE]\n\n');
}

function responses(res: ServerResponse, model: string, stream: boolean) {
	const part = { type: 'output_text', text: REPLY, annotations: [] };
	const item = {
		id: 'msg_mock',
		type: 'message',
		role: 'assistant',
		status: 'completed',
		content: [part]
	};
	const response = {
		id: 'resp_mock',
		object: 'response',
		created_at: Math.floor(Date.now() / 1000),
		model,
		status: 'completed',
		output: [item],
		usage: {
			input_tokens: INPUT_TOKENS,
			input_tokens_details: { cached_tokens: 0 },
			output_tokens: OUTPUT_TOKENS,
			output_tokens_details: { reasoning_tokens: 0 },
			total_tokens: INPUT_TOKENS + OUTPUT_TOKENS
		}
	};
	if (!stream) return sendJson(res, 200, response);

	const unfinished = { ...response, status: 'in_progress', output: [], usage: null };
	const at = { item_id: item.id, output_index: 0, content_index: 0 };
	const events: [string, object][] = [
		['response.created', { response: unfinished }],
		['response.in_progress', { response: unfinished }],
		[
			'response.output_item.added',
			{ output_index: 0, item: { ...item, status: 'in_progress', content: [] } }
		],
		['response.content_part.added', { ...at, part: { ...part, text: '' } }],
		['response.output_text.delta', { ...at, delta: REPLY }],
		['response.output_text.done', { ...at, text: REPLY }],
		['response.content_part.done', { ...at, part }],
		['response.output_item.done', { output_index: 0, item }],
		['response.completed', { response }]
	];
	openStream(res);
	events.forEach(([type, data], i) => {
		res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: i, ...data })}\n\n`);
	});
	res.end();
}

async function handle(req: IncomingMessage, res: ServerResponse) {
	const path = new URL(req.url ?? '/', 'http://mock').pathname;
	const [, prefix = '', route = ''] = /^(\/native|\/broken)?\/v1\/(.+)$/.exec(path) ?? [];

	// the unauthenticated listing is what Playwright polls to see that the mock is up
	if (path !== '/v1/models' && req.headers.authorization !== `Bearer ${MOCK_KEY}`) {
		return sendJson(res, 401, { error: { message: 'Incorrect API key provided' } });
	}
	if (req.method === 'GET' && route === 'models') {
		const id = prefix === '/native' ? NATIVE_MODEL : CHAT_MODEL;
		return sendJson(res, 200, { object: 'list', data: [{ id, object: 'model' }] });
	}
	if (req.method === 'POST' && prefix === '/broken') {
		return sendJson(res, 500, { error: { message: 'The mock provider is broken' } });
	}
	if (req.method === 'POST' && route === 'chat/completions') {
		const body = await readJson(req);
		return chat(res, body.model ?? CHAT_MODEL, body.stream === true);
	}
	if (req.method === 'POST' && route === 'responses' && prefix === '/native') {
		const body = await readJson(req);
		return responses(res, body.model ?? NATIVE_MODEL, body.stream === true);
	}
	sendJson(res, 404, { error: { message: `The mock has no route ${req.method} ${path}` } });
}

const server = createServer((req, res) => {
	handle(req, res).catch((error: unknown) => {
		sendJson(res, 500, { error: { message: String(error) } });
	});
});
server.listen(MOCK_PORT, '127.0.0.1');
process.on('SIGTERM', () => {
	server.closeAllConnections();
	server.close();
});
