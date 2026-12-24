/** Made-up records for the gallery. */
export interface SampleToken {
	id: string;
	name: string;
	prefix: string;
	status: 'normal' | 'attention' | 'alarm' | 'off';
	statusLabel: string;
	requests: number;
	spend: number;
	limit: number | null;
	lastUsed: string | null;
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const TOKENS: SampleToken[] = [
	['checkout-api', 'uprx_7Kd2', 'normal', 'Active', 48_210, 212.4, 400, ago(1)],
	['ci-indexer', 'uprx_l1IO', 'attention', 'Expires in 3 days', 9_312, 88.02, 100, ago(14)],
	[
		'support-summaries-eu-west-production',
		'uprx_Qm40',
		'alarm',
		'Over budget',
		31_877,
		312.18,
		250,
		ago(52)
	],
	['notebook-anna', 'uprx_vB8s', 'normal', 'Active', 214, 1.0934, null, ago(60 * 26)],
	['old-crawler', 'uprx_0OoQ', 'off', 'Revoked', 0, 0, 50, null]
].map(([name, prefix, status, statusLabel, requests, spend, limit, lastUsed]) => ({
	id: String(prefix),
	name,
	prefix,
	status,
	statusLabel,
	requests,
	spend,
	limit,
	lastUsed
})) as SampleToken[];

export const SPEND = [
	31, 38, 22, 18, 44, 52, 49, 57, 41, 24, 20, 58, 66, 61, 72, 55, 29, 26, 70, 83, 78, 96, 74
].map((value, i) => ({ label: `Dec ${i + 1}`, value }));

export const MODELS = [
	'claude-opus-5-6',
	'claude-haiku-5',
	'gpt-6.2-sol',
	'gpt-6.2-terra',
	'gemini-3.5-pro',
	'azure-eu/gpt-6.2-sol',
	'meta-llama/llama-4'
].map((value) => ({ value, label: value }));

export const SAMPLES = [
	{
		label: 'Python',
		code: `from openai import OpenAI

client = OpenAI(base_url="https://llm.example.com/v1", api_key=os.environ["UPROX_TOKEN"])
response = client.responses.create(model="claude-opus-5-6", input="Hello")`
	},
	{
		label: 'TypeScript',
		code: `const client = new OpenAI({ baseURL: 'https://llm.example.com/v1' });
await client.responses.create({ model: 'claude-opus-5-6', input: 'Hello' });`
	},
	{
		label: 'curl',
		code: `curl https://llm.example.com/v1/responses \\
  -H "Authorization: Bearer $UPROX_TOKEN" \\
  -d '{"model": "claude-opus-5-6", "input": "Hello"}'`
	}
];

export const ALL_PERMISSIONS = [
	'usage.read',
	'requests.read',
	'tokens.read',
	'members.write',
	'connections.write',
	'teams.write',
	'settings.write'
].map((permission) => ({ permission }));
