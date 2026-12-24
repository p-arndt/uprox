import { describe, expect, it } from 'vitest';
import {
	addressError,
	aliasUsing,
	defaultLabel,
	movesHost,
	slugFromLabel,
	testOutcome
} from '#lib/features/connections/connections.ts';
import { slugify } from '#lib/server/input.ts';
import { PROVIDERS } from '#lib/server/providers.ts';

describe('slugFromLabel', () => {
	it('previews the slug the server derives', () => {
		const labels = [
			'Azure EU',
			'  Größe & Co. ',
			'--x--',
			'東京',
			'a'.repeat(80),
			`${'b'.repeat(62)} c`
		];
		for (const label of labels) expect(slugFromLabel(label)).toBe(slugify(label));
	});
});

describe('defaultLabel', () => {
	const existing = (...slugs: string[]) =>
		slugs.map((slug) => ({ slug, label: slug, provider: 'openai' }));

	it('is the provider name, numbered until its slug is free', () => {
		expect(defaultLabel(PROVIDERS.openai, [])).toBe('OpenAI');
		expect(defaultLabel(PROVIDERS.openai, existing('openai', 'openai-2'))).toBe('OpenAI 3');
		expect(defaultLabel(PROVIDERS.custom, [])).toBe('Custom');
	});
});

describe('addressError', () => {
	it('accepts http only where the provider does', () => {
		expect(addressError(PROVIDERS.ollama, 'http://ollama:11434')).toBeNull();
		expect(addressError(PROVIDERS.azure, 'http://x.example')).toContain('https://');
		expect(addressError(PROVIDERS.azure, 'https://x.example')).toBeNull();
	});

	it('rejects a missing or partial address, and ignores it for fixed ones', () => {
		expect(addressError(PROVIDERS.custom, ' ')).toBe('Enter the address');
		expect(addressError(PROVIDERS.custom, 'api.example.com/v1')).not.toBeNull();
		expect(addressError(PROVIDERS.openai, '')).toBeNull();
	});
});

describe('movesHost', () => {
	it('asks for the key when scheme, host or port changes, not for a new path', () => {
		expect(movesHost('https://a.example/v1', 'https://a.example/v2')).toBe(false);
		expect(movesHost('https://a.example', 'https://b.example')).toBe(true);
		expect(movesHost('https://a.example', 'http://a.example')).toBe(true);
		expect(movesHost('https://a.example', 'https://a.exam ple')).toBe(false);
	});
});

describe('aliasUsing', () => {
	it('matches the whole slug only', () => {
		const aliases = [{ name: 'smart', targets: ['gpt-5', 'azure-eu/gpt-5'] }];
		expect(aliasUsing('azure-eu', aliases)).toBe('smart');
		expect(aliasUsing('azure', aliases)).toBeNull();
	});
});

describe('testOutcome', () => {
	it('keeps a failed test apart from a test that never ran', () => {
		expect(testOutcome({ status: 'ok', data: { ok: false, message: 'x' } }).status).toBe('failed');
		expect(testOutcome({ status: 'unavailable', reason: 'x' }).status).toBe('untested');
		expect(testOutcome({ status: 'not_found' }).status).toBe('untested');
	});
});
