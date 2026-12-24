/**
 * The Responses API through uprox with the official OpenAI SDK: the same code
 * drives a Claude model and a GPT model, streaming and with a tool call.
 *
 * Run:
 *   UPROX_TOKEN=uprox_live_… pnpm example
 */
import OpenAI from 'openai';

const client = new OpenAI({
	apiKey: process.env.UPROX_TOKEN || 'uprox_live_REPLACE_ME',
	baseURL: process.env.UPROX_URL || 'http://localhost:5173/v1'
});

const MODELS = [
	process.env.UPROX_CLAUDE_MODEL || 'claude-opus-5-6',
	process.env.UPROX_GPT_MODEL || 'gpt-6.2-sol'
];

const TOOLS: OpenAI.Responses.Tool[] = [
	{
		type: 'function',
		name: 'get_weather',
		description: 'Get the current weather for a city.',
		parameters: {
			type: 'object',
			properties: { city: { type: 'string' } },
			required: ['city'],
			additionalProperties: false
		},
		strict: true
	}
];

async function stream(model: string) {
	const events = await client.responses.create({
		model,
		input: 'Count from 1 to 5.',
		store: false,
		stream: true
	});
	for await (const event of events) {
		if (event.type === 'response.output_text.delta') process.stdout.write(event.delta);
	}
	process.stdout.write('\n');
}

async function toolCall(model: string) {
	// uprox stores no conversations, so the whole history goes with every request.
	const input: OpenAI.Responses.ResponseInput = [
		{ role: 'user', content: 'What is the weather in Berlin? Answer in one sentence.' }
	];

	for (let turn = 0; turn < 5; turn++) {
		const response = await client.responses.create({
			model,
			input,
			tools: TOOLS,
			store: false,
			// Without it a stateless request loses the reasoning between tool turns.
			include: ['reasoning.encrypted_content']
		});

		const calls = response.output.filter((item) => item.type === 'function_call');
		if (calls.length === 0) {
			console.log(response.output_text);
			return;
		}

		input.push(...(response.output as OpenAI.Responses.ResponseInputItem[]));
		for (const call of calls) {
			const { city } = JSON.parse(call.arguments) as { city: string };
			console.log(`-> ${call.name}(${city})`);
			input.push({
				type: 'function_call_output',
				call_id: call.call_id,
				output: JSON.stringify({ city, temperatureC: 21, condition: 'sunny' })
			});
		}
	}
}

async function main() {
	for (const model of MODELS) {
		console.log(`\n== ${model}`);
		await stream(model);
		await toolCall(model);
	}
}

main().catch((err) => {
	console.error('Request failed:', err instanceof Error ? err.message : err);
	process.exitCode = 1;
});
