/** The code a client needs to reach the gateway, per API format and language. */

export const PLACEHOLDER_TOKEN = 'YOUR_TOKEN';
export const PLACEHOLDER_MODEL = 'MODEL_NAME';

export type ApiFormat = 'responses' | 'messages' | 'chat';

export interface FormatInfo {
	id: ApiFormat;
	label: string;
	description: string;
}

/** Recommended first. */
export const FORMATS: readonly FormatInfo[] = [
	{
		id: 'responses',
		label: 'Responses',
		description: 'Recommended for new code. Works with every text model.'
	},
	{
		id: 'messages',
		label: 'Messages',
		description: 'For the Anthropic SDK and Claude Code. Works with every text model.'
	},
	{ id: 'chat', label: 'Chat', description: 'For tools that only know Chat Completions.' }
];

export const CLAUDE_CODE = 'Claude Code';

export interface SnippetInput {
	/** the gateway's address without a trailing slash and without /v1 */
	baseUrl: string;
	/** blank: a placeholder takes its place */
	token?: string;
	/** blank: a placeholder, or no model lines at all for Claude Code */
	model?: string;
}

export interface Snippet {
	/** the language, and its tab */
	label: string;
	code: string;
}

/** A JSON string literal, which Python, JavaScript and JSON all read the same way. */
const quote = (value: string) => JSON.stringify(value);

/** Closes and reopens the single quotes a curl body is wrapped in. */
const insideSingleQuotes = (value: string) => value.replaceAll("'", `'\\''`);

const insideDoubleQuotes = (value: string) => value.replace(/[\\"$`]/g, '\\$&');

const PROMPT = 'Say hello';
const message = `[{"role": "user", "content": ${quote(PROMPT)}}]`;

function curl(url: string, token: string, body: string, headers: string[] = []): Snippet {
	const lines = [
		`curl ${url}`,
		`-H "Authorization: Bearer ${insideDoubleQuotes(token)}"`,
		...headers.map((h) => `-H "${h}"`),
		'-H "Content-Type: application/json"',
		`-d '${insideSingleQuotes(body)}'`
	];
	return { label: 'curl', code: lines.join(' \\\n  ') };
}

const openaiPython = (base: string, token: string, call: string) => `from openai import OpenAI

client = OpenAI(
    base_url=${quote(`${base}/v1`)},
    api_key=${quote(token)},
)

${call}`;

const openaiTypeScript = (
	base: string,
	token: string,
	call: string
) => `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: ${quote(`${base}/v1`)},
  apiKey: ${quote(token)},
});

${call}`;

function responses(base: string, token: string, model: string): Snippet[] {
	return [
		curl(`${base}/v1/responses`, token, `{"model": ${quote(model)}, "input": ${quote(PROMPT)}}`),
		{
			label: 'Python',
			code: openaiPython(
				base,
				token,
				`response = client.responses.create(
    model=${quote(model)},
    input=${quote(PROMPT)},
)
print(response.output_text)`
			)
		},
		{
			label: 'TypeScript',
			code: openaiTypeScript(
				base,
				token,
				`const response = await client.responses.create({
  model: ${quote(model)},
  input: ${quote(PROMPT)},
});
console.log(response.output_text);`
			)
		}
	];
}

function messages(base: string, token: string, model: string): Snippet[] {
	return [
		curl(
			`${base}/v1/messages`,
			token,
			`{"model": ${quote(model)}, "max_tokens": 500, "messages": ${message}}`,
			['anthropic-version: 2023-06-01']
		),
		{
			label: 'Python',
			code: `from anthropic import Anthropic

client = Anthropic(
    base_url=${quote(base)},
    auth_token=${quote(token)},
)

message = client.messages.create(
    model=${quote(model)},
    max_tokens=500,
    messages=${message},
)
print(message.content)`
		},
		{
			label: 'TypeScript',
			code: `import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({
  baseURL: ${quote(base)},
  authToken: ${quote(token)},
});

const message = await client.messages.create({
  model: ${quote(model)},
  max_tokens: 500,
  messages: [{ role: "user", content: ${quote(PROMPT)} }],
});
console.log(message.content);`
		}
	];
}

function chat(base: string, token: string, model: string): Snippet[] {
	return [
		curl(
			`${base}/v1/chat/completions`,
			token,
			`{"model": ${quote(model)}, "messages": ${message}}`
		),
		{
			label: 'Python',
			code: openaiPython(
				base,
				token,
				`completion = client.chat.completions.create(
    model=${quote(model)},
    messages=${message},
)
print(completion.choices[0].message.content)`
			)
		},
		{
			label: 'TypeScript',
			code: openaiTypeScript(
				base,
				token,
				`const completion = await client.chat.completions.create({
  model: ${quote(model)},
  messages: [{ role: "user", content: ${quote(PROMPT)} }],
});
console.log(completion.choices[0].message.content);`
			)
		}
	];
}

/** Every language of one format. The Claude Code setup is separate, see {@link claudeCode}. */
export function snippets(format: ApiFormat, input: SnippetInput): Snippet[] {
	const token = input.token || PLACEHOLDER_TOKEN;
	const model = input.model?.trim() || PLACEHOLDER_MODEL;
	const build = { responses, messages, chat }[format];
	return build(input.baseUrl, token, model);
}

/**
 * The address has no /v1, because Claude Code adds it. Without a model Claude Code
 * keeps its own defaults; with one, the background tasks have to follow, or they ask
 * for a Haiku model the token may not reach.
 */
export function claudeCode({ baseUrl, token, model }: SnippetInput): Snippet {
	const variables: [string, string][] = [
		['ANTHROPIC_BASE_URL', baseUrl],
		['ANTHROPIC_AUTH_TOKEN', token || PLACEHOLDER_TOKEN]
	];
	const name = model?.trim();
	if (name) variables.push(['ANTHROPIC_MODEL', name], ['ANTHROPIC_DEFAULT_HAIKU_MODEL', name]);
	return {
		label: CLAUDE_CODE,
		code: [
			...variables.map(([key, value]) => `export ${key}="${insideDoubleQuotes(value)}"`),
			'claude'
		].join('\n')
	};
}
