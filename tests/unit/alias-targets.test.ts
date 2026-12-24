import { describe, expect, it } from 'vitest';
import {
	isServed,
	moved,
	targetErrors,
	targetHint,
	targetOptions,
	type TargetContext
} from '#lib/features/aliases/alias-targets.ts';

const context: TargetContext = {
	connections: [
		{ id: '1', slug: 'openai', provider: 'openai' },
		{ id: '2', slug: 'eu', provider: 'custom' }
	],
	listed: { '1': ['gpt-5', 'o3'], '2': ['gpt-5', 'meta/llama'] },
	aliases: ['smart', 'gpt-5']
};

describe('targetOptions', () => {
	it('adds the names per connection only where several serve a model', () => {
		expect(targetOptions(context, [])).toEqual([
			'gpt-5',
			'openai/gpt-5',
			'eu/gpt-5',
			'meta/llama',
			'o3'
		]);
	});

	it('falls back to the known models while nothing is listed', () => {
		expect(targetOptions({ ...context, listed: null }, ['x'])).toEqual(['x']);
	});
});

describe('isServed', () => {
	it('treats a prefix as a connection only when that connection exists', () => {
		expect(isServed('eu/gpt-5', context)).toBe(true);
		expect(isServed('eu/o3', context)).toBe(false);
		expect(isServed('meta/llama', context)).toBe(true);
	});

	it('does not claim to know while a list is missing or incomplete', () => {
		expect(isServed('nope', context)).toBe(false);
		expect(isServed('nope', { ...context, listed: null })).toBeNull();
		expect(isServed('nope', { ...context, listed: { '1': ['gpt-5'], '2': [] } })).toBeNull();
		const azure = [{ id: '1', slug: 'az', provider: 'azure' }];
		expect(isServed('my-deployment', { ...context, connections: azure })).toBeNull();
	});
});

describe('targetHint', () => {
	it('names aliases, unless the alias shadows a real model', () => {
		expect(targetHint('smart', context)).toContain('alias');
		expect(targetHint('gpt-5', context)).toBeNull();
		expect(targetHint('nope', context)).toBe('No connection serves this model.');
	});
});

describe('target list', () => {
	it('moves an entry without changing the input', () => {
		const list = ['a', 'b', 'c'];
		expect(moved(list, 2, 0)).toEqual(['c', 'a', 'b']);
		expect(list).toEqual(['a', 'b', 'c']);
	});

	it('flags the later of two equal entries and empty ones', () => {
		expect(targetErrors(['a', ' a ', ''])).toEqual([
			null,
			'Already in the list',
			'Choose a model or remove this entry'
		]);
		expect(targetErrors([''])).toEqual(['Choose a model']);
	});
});
