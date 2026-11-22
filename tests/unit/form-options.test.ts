import { describe, it, expect } from 'vitest';
import { endpointPlaceholder } from '#lib/components/form/form-options.ts';

describe('endpointPlaceholder', () => {
	it('matches the provider', () => {
		expect(endpointPlaceholder('custom')).toBe('https://api.groq.com/openai/v1');
		expect(endpointPlaceholder('ollama')).toBe('http://localhost:11434');
		expect(endpointPlaceholder('azure')).toBe('https://my-resource.openai.azure.com');
		expect(endpointPlaceholder(undefined)).toBe('https://my-resource.openai.azure.com');
	});
});
