import { describe, expect, it } from 'vitest';
import { bareName, cheapest, isClaudeModel, textModels } from '#lib/features/connect/models.ts';
import { claudeCode, FORMATS, snippets } from '#lib/features/connect/snippets.ts';

const input = { baseUrl: 'https://llm.example.com', token: 'uprox_live_x', model: 'gpt-5.4' };
const codeOf = (format: 'responses' | 'messages' | 'chat', label: string, over = {}) =>
	snippets(format, { ...input, ...over }).find((s) => s.label === label)!.code;

describe('snippets', () => {
	it('leads with Responses and offers curl first in every format', () => {
		expect(FORMATS.map((f) => f.id)).toEqual(['responses', 'messages', 'chat']);
		for (const { id } of FORMATS) {
			expect(snippets(id, input).map((s) => s.label)).toEqual(['curl', 'Python', 'TypeScript']);
		}
	});

	it('puts /v1 into the base URL of the OpenAI SDK but not of the Anthropic SDK', () => {
		expect(codeOf('responses', 'Python')).toContain('base_url="https://llm.example.com/v1"');
		expect(codeOf('chat', 'TypeScript')).toContain('baseURL: "https://llm.example.com/v1"');
		expect(codeOf('messages', 'Python')).toContain('base_url="https://llm.example.com",');
		expect(codeOf('messages', 'Python')).toContain('auth_token="uprox_live_x"');
		expect(codeOf('messages', 'TypeScript')).toContain('authToken: "uprox_live_x"');
	});

	it('sends a body that is valid JSON', () => {
		for (const { id } of FORMATS) {
			const body = codeOf(id, 'curl').match(/-d '(.*)'$/)![1]!;
			expect(JSON.parse(body)).toMatchObject({ model: 'gpt-5.4' });
		}
	});

	it('keeps a typed model name from breaking out of the shell quotes', () => {
		expect(codeOf('responses', 'curl', { model: "a'; rm -rf ~ #" })).toContain(`"a'\\''; rm`);
		const code = claudeCode({ ...input, model: '$(id)"`' }).code;
		expect(code).toContain('ANTHROPIC_MODEL="\\$(id)\\"\\`"');
	});

	it('names placeholders instead of leaving gaps', () => {
		const code = codeOf('responses', 'curl', { token: undefined, model: ' ' });
		expect(code).toContain('Bearer YOUR_TOKEN');
		expect(code).toContain('"model": "MODEL_NAME"');
	});
});

describe('claudeCode', () => {
	it('sets address and token, and no model unless one is chosen', () => {
		expect(claudeCode({ ...input, model: '' }).code).toBe(
			'export ANTHROPIC_BASE_URL="https://llm.example.com"\nexport ANTHROPIC_AUTH_TOKEN="uprox_live_x"\nclaude'
		);
		const chosen = claudeCode({ ...input, model: 'claude-opus-5-6' }).code;
		expect(chosen).toContain('export ANTHROPIC_MODEL="claude-opus-5-6"');
		expect(chosen).toContain('export ANTHROPIC_DEFAULT_HAIKU_MODEL="claude-opus-5-6"');
	});
});

describe('models', () => {
	it('offers text models once and leaves out the rest', () => {
		expect(
			textModels([
				'gpt-5.4',
				'text-embedding-3-small',
				'claude-opus-5-6',
				'gpt-5.4',
				'gpt-4o-transcribe',
				'dall-e-3'
			])
		).toEqual(['claude-opus-5-6', 'gpt-5.4']);
	});

	it('starts with the cheapest priced model, or any when none has a price', () => {
		const prices: Record<string, number> = { a: 5, b: 2 };
		expect(cheapest(['x', 'a', 'b'], (m) => prices[m] ?? null)).toBe('b');
		expect(cheapest(['x', 'y'], () => null)).toBe('x');
		expect(cheapest([], () => null)).toBeNull();
	});

	it('judges an alias by its first target', () => {
		const aliases = [{ name: 'smart', targets: ['anthropic/claude-opus-5-6', 'gpt-5.4'] }];
		expect(isClaudeModel('smart', aliases)).toBe(true);
		expect(isClaudeModel('gpt-5.4', aliases)).toBe(false);
	});

	it('strips only prefixes that are connections', () => {
		const slugs = new Set(['azure-eu']);
		expect(bareName('azure-eu/gpt-5.4', slugs)).toBe('gpt-5.4');
		expect(bareName('meta-llama/llama-4', slugs)).toBe('meta-llama/llama-4');
	});
});
