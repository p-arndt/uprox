import { describe, expect, it } from 'vitest';
import { providerForModel } from '#lib/server/providers.ts';

describe('providerForModel', () => {
	it('routes by prefix, case-insensitively', () => {
		expect(providerForModel('claude-opus-4-7')?.id).toBe('anthropic');
		expect(providerForModel('GPT-4o')?.id).toBe('openai');
		// Gemini's prefixes don't collide with any other provider's namespace
		expect(providerForModel('gemini-2.5-flash')?.id).toBe('gemini');
		expect(providerForModel('Gemini-3.5-Flash')?.id).toBe('gemini');
		expect(providerForModel('gemma-3-27b')?.id).toBe('gemini');
		expect(providerForModel('gemini-embedding-001')?.id).toBe('gemini');
	});

	it('returns OpenAI for the shared OpenAI/Azure namespace (declaration order)', () => {
		expect(providerForModel('gpt-4o')?.id).toBe('openai');
		expect(providerForModel('text-embedding-3-small')?.id).toBe('openai');
	});

	it('returns null for unknown models or missing input', () => {
		expect(providerForModel('mystery-model')).toBeNull();
		expect(providerForModel(undefined)).toBeNull();
	});
});
