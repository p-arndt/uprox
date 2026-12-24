/**
 * Google's GenAI SDK through uprox. The `/v1beta` routes forward Gemini's own
 * format, so Gemini-only features work. They serve Gemini models only; use
 * `/v1/responses` for every other model.
 *
 * Run:
 *   pnpm add -D @google/genai
 *   UPROX_TOKEN=uprox_live_… pnpm tsx examples/use-gateway-gemini.ts
 */
import { GoogleGenAI } from '@google/genai';

// The SDK appends the API version itself, so it gets the address without one.
const baseUrl = (process.env.UPROX_URL || 'http://localhost:5173/v1').replace(
	/\/v1(beta)?\/?$/,
	''
);

const ai = new GoogleGenAI({
	apiKey: process.env.UPROX_TOKEN || 'uprox_live_REPLACE_ME',
	httpOptions: { baseUrl, apiVersion: 'v1beta' }
});

const MODEL = process.env.UPROX_GEMINI_MODEL || 'gemini-2.5-flash';

async function main() {
	console.log('Available models:');
	for await (const model of await ai.models.list()) console.log('-', model.name);

	const response = await ai.models.generateContent({
		model: MODEL,
		contents: 'In one sentence: what is an LLM gateway?',
		config: { systemInstruction: 'You are concise.' }
	});
	console.log('\nResponse:', response.text);

	const count = await ai.models.countTokens({ model: MODEL, contents: 'How many tokens is this?' });
	console.log('Token count:', count.totalTokens);

	console.log('\nStreaming:');
	const stream = await ai.models.generateContentStream({
		model: MODEL,
		contents: 'Count from 1 to 5.'
	});
	for await (const chunk of stream) process.stdout.write(chunk.text ?? '');
	process.stdout.write('\n');
}

main().catch((err) => {
	console.error('Request failed:', err instanceof Error ? err.message : err);
	process.exitCode = 1;
});
