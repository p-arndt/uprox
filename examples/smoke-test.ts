/**
 * Checks a running uprox against real providers: every model through all three
 * APIs, each time as plain text, as a stream and with a tool call. Costs a few
 * cents, depending on the models.
 *
 * Run:
 *   pnpm smoke                             one GPT and one Claude model
 *   pnpm smoke gemini-3-flash azure/gpt-5  any models the token may use
 */
const BASE_URL = (process.env.UPROX_URL || 'http://localhost:5173/v1').replace(/\/$/, '');
const TOKEN = process.env.UPROX_TOKEN;
const DEFAULT_MODELS = [
	process.env.UPROX_GPT_MODEL || 'gpt-6.2-sol',
	process.env.UPROX_CLAUDE_MODEL || 'claude-opus-5-6'
];

// Reasoning counts towards the limit, so a tight one would cut answers off.
const MAX_TOKENS = 2_000;
const TIMEOUT_MS = 120_000;

const COUNT_PROMPT = 'Count from 1 to 20, separated by spaces. Reply with the numbers only.';
const WEATHER_PROMPT =
	'Use the tool to look up the temperature in Berlin, then tell me the number in one sentence.';
const TEMPERATURE = '17';
const TOOL = {
	name: 'get_temperature',
	description: 'Get the current temperature of a city in degrees Celsius.',
	schema: {
		type: 'object',
		properties: { city: { type: 'string' } },
		required: ['city'],
		additionalProperties: false
	}
};

interface Usage {
	input_tokens?: number;
	output_tokens?: number;
	prompt_tokens?: number;
	completion_tokens?: number;
}

/** The fields this script reads, across the answers and stream events of all three APIs. */
interface Payload {
	type?: string;
	error?: { message?: string };
	usage?: Usage | null;
	response?: { usage?: Usage | null };
	message?: { usage?: Usage | null };
	output?: {
		type: string;
		call_id?: string;
		arguments?: string;
		content?: { text?: string }[];
	}[];
	choices?: {
		message?: { content?: string | null; tool_calls?: ChatCall[] };
		delta?: { content?: string | null };
	}[];
	content?: { type: string; text?: string; id?: string; input?: unknown }[];
	delta?: string | { text?: string };
}

interface ChatCall {
	id: string;
	function: { arguments: string };
}

interface ToolCall {
	id: string;
	args: unknown;
}

interface Api {
	path: string;
	body(items: unknown[]): object;
	/** added to the body of a streamed request */
	streamOptions?: object;
	tool: object;
	text(answer: Payload): string;
	toolCall(answer: Payload): ToolCall | undefined;
	/** what the next request adds to the conversation */
	toolResult(answer: Payload, id: string): unknown[];
	delta(event: Payload): string;
	/** ends every complete stream */
	end: string;
}

const APIS: Api[] = [
	{
		path: 'responses',
		body: (input) => ({
			input,
			max_output_tokens: MAX_TOKENS,
			store: false,
			// Without it a stateless request loses the reasoning between tool turns.
			include: ['reasoning.encrypted_content']
		}),
		tool: {
			type: 'function',
			name: TOOL.name,
			description: TOOL.description,
			parameters: TOOL.schema,
			strict: true
		},
		text: (answer) =>
			(answer.output ?? [])
				.filter((item) => item.type === 'message')
				.flatMap((item) => item.content ?? [])
				.map((part) => part.text ?? '')
				.join(''),
		toolCall: (answer) => {
			const call = answer.output?.find((item) => item.type === 'function_call');
			return call && { id: call.call_id ?? '', args: JSON.parse(call.arguments ?? '') };
		},
		toolResult: (answer, id) => [
			...(answer.output ?? []),
			{ type: 'function_call_output', call_id: id, output: TEMPERATURE }
		],
		delta: (event) =>
			event.type === 'response.output_text.delta' && typeof event.delta === 'string'
				? event.delta
				: '',
		end: '"response.completed"'
	},
	{
		path: 'chat/completions',
		body: (messages) => ({ messages, max_completion_tokens: MAX_TOKENS }),
		streamOptions: { stream_options: { include_usage: true } },
		tool: {
			type: 'function',
			function: { name: TOOL.name, description: TOOL.description, parameters: TOOL.schema }
		},
		text: (answer) => answer.choices?.[0]?.message?.content ?? '',
		toolCall: (answer) => {
			const call = answer.choices?.[0]?.message?.tool_calls?.[0];
			return call && { id: call.id, args: JSON.parse(call.function.arguments) };
		},
		toolResult: (answer, id) => [
			answer.choices?.[0]?.message,
			{ role: 'tool', tool_call_id: id, content: TEMPERATURE }
		],
		delta: (event) => event.choices?.[0]?.delta?.content ?? '',
		end: 'data: [DONE]'
	},
	{
		path: 'messages',
		body: (messages) => ({ messages, max_tokens: MAX_TOKENS }),
		tool: { name: TOOL.name, description: TOOL.description, input_schema: TOOL.schema },
		text: (answer) => (answer.content ?? []).map((part) => part.text ?? '').join(''),
		toolCall: (answer) => {
			const call = answer.content?.find((part) => part.type === 'tool_use');
			return call && { id: call.id ?? '', args: call.input };
		},
		toolResult: (answer, id) => [
			{ role: 'assistant', content: answer.content },
			{
				role: 'user',
				content: [{ type: 'tool_result', tool_use_id: id, content: TEMPERATURE }]
			}
		],
		delta: (event) => (typeof event.delta === 'object' ? (event.delta.text ?? '') : ''),
		end: '"message_stop"'
	}
];

const spent = { input: 0, output: 0 };

/** Counts one request. A stream repeats its usage, so the highest figures are the final ones. */
function addUsage(payloads: Payload[]) {
	const usages = payloads.map((p) => p.usage ?? p.response?.usage ?? p.message?.usage ?? {});
	const input = Math.max(0, ...usages.map((u) => u.input_tokens ?? u.prompt_tokens ?? 0));
	const output = Math.max(0, ...usages.map((u) => u.output_tokens ?? u.completion_tokens ?? 0));
	if (input === 0 || output === 0) throw new Error('the answer reports no token usage');
	spent.input += input;
	spent.output += output;
}

async function call(path: string, body?: object): Promise<Response> {
	const response = await fetch(`${BASE_URL}/${path}`, {
		method: body ? 'POST' : 'GET',
		headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
		body: body && JSON.stringify(body),
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (response.ok) return response;

	const text = await response.text();
	let message = text.slice(0, 300);
	try {
		message = (JSON.parse(text) as Payload).error?.message ?? message;
	} catch {
		// not JSON: the raw text is the best explanation there is
	}
	throw new Error(`HTTP ${response.status}: ${message}`);
}

async function ask(api: Api, body: object): Promise<Payload> {
	const answer = (await (await call(api.path, body)).json()) as Payload;
	addUsage([answer]);
	return answer;
}

function expectCount(text: string) {
	const numbers = text.match(/\d+/g) ?? [];
	if (numbers.join(' ') !== Array.from({ length: 20 }, (_, i) => i + 1).join(' ')) {
		throw new Error(`unexpected answer: ${JSON.stringify(text.slice(0, 200))}`);
	}
}

const user = (content: string) => ({ role: 'user', content });

async function plainText(api: Api, model: string) {
	const answer = await ask(api, { model, ...api.body([user(COUNT_PROMPT)]) });
	expectCount(api.text(answer));
}

async function streamed(api: Api, model: string): Promise<string> {
	const start = performance.now();
	const response = await call(api.path, {
		model,
		stream: true,
		...api.streamOptions,
		...api.body([user(COUNT_PROMPT)])
	});
	if (!response.body) throw new Error('the stream has no body');

	const decoder = new TextDecoder();
	const events: Payload[] = [];
	let raw = '';
	let parsed = 0;
	let text = '';
	let firstText = 0;
	for await (const chunk of response.body) {
		raw += decoder.decode(chunk, { stream: true });
		for (let end = raw.indexOf('\n', parsed); end >= 0; end = raw.indexOf('\n', parsed)) {
			const line = raw.slice(parsed, end).trim();
			parsed = end + 1;
			if (!line.startsWith('data: {')) continue;
			const event = JSON.parse(line.slice('data: '.length)) as Payload;
			events.push(event);
			text += api.delta(event);
			if (text && !firstText) firstText = performance.now() - start;
		}
	}

	if (!raw.includes(api.end)) throw new Error(`the stream broke off before ${api.end}`);
	expectCount(text);
	addUsage(events);
	return `first text after ${seconds(firstText)}`;
}

async function toolUse(api: Api, model: string) {
	const conversation: unknown[] = [user(WEATHER_PROMPT)];
	const request = () => ({ model, tools: [api.tool], ...api.body(conversation) });

	const first = await ask(api, request());
	const wanted = api.toolCall(first);
	if (!wanted) throw new Error(`no tool call, but: ${JSON.stringify(api.text(first))}`);
	if (!/berlin/i.test(JSON.stringify(wanted.args))) {
		throw new Error(`wrong tool arguments: ${JSON.stringify(wanted.args)}`);
	}

	conversation.push(...api.toolResult(first, wanted.id));
	const text = api.text(await ask(api, request()));
	if (!text.includes(TEMPERATURE)) {
		throw new Error(`the answer ignores the tool result: ${JSON.stringify(text)}`);
	}
}

const CHECKS: [string, (api: Api, model: string) => Promise<string | void>][] = [
	['text', plainText],
	['stream', streamed],
	['tool', toolUse]
];

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Runs all checks for one model and returns how many failed. */
async function checkModel(model: string): Promise<number> {
	let failed = 0;
	for (const api of APIS) {
		for (const [name, check] of CHECKS) {
			const label = `/v1/${api.path}`.padEnd(21) + name.padEnd(8);
			const start = performance.now();
			try {
				const note = await check(api, model);
				const took = seconds(performance.now() - start);
				console.log(`  ok    ${label}${took}${note ? `, ${note}` : ''}`);
			} catch (error) {
				failed++;
				console.log(`  FAIL  ${label}${error instanceof Error ? error.message : error}`);
			}
		}
	}
	return failed;
}

interface ModelInfo {
	model_name: string;
	model_info: { input_cost_per_token: number | null; output_cost_per_token: number | null };
}

function costNote(info: ModelInfo | undefined): string {
	const { input_cost_per_token: input, output_cost_per_token: output } = info?.model_info ?? {};
	if (input == null || output == null) return 'no price known';
	return `about $${(spent.input * input + spent.output * output).toFixed(4)}`;
}

async function main() {
	if (!TOKEN) throw new Error('Put a token into UPROX_TOKEN in .env first.');
	const models = process.argv.length > 2 ? process.argv.slice(2) : DEFAULT_MODELS;
	const { data } = (await (await call('model/info')).json()) as { data: ModelInfo[] };

	let failed = 0;
	for (const model of models) {
		console.log(`\n${model}`);
		const info = data.find((entry) => entry.model_name === model);
		if (!info) {
			// A qualified name is valid without being listed, so this is only a hint.
			console.log(
				`  not listed for this token; listed: ${data.map((m) => m.model_name).join(', ')}`
			);
		}
		spent.input = spent.output = 0;
		failed += await checkModel(model);
		console.log(`  ${spent.input} input + ${spent.output} output tokens, ${costNote(info)}`);
	}

	const total = models.length * APIS.length * CHECKS.length;
	console.log(`\n${total - failed} of ${total} checks passed.`);
	if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
	const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined;
	const code = cause && 'code' in cause ? ` (${cause.code})` : '';
	console.error(`${error instanceof Error ? error.message : error}${code}`);
	process.exitCode = 1;
});
