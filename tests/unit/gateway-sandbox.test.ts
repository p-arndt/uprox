import { describe, expect, it } from 'vitest';
import { sandboxDenial } from '#lib/server/gateway/guards.ts';

describe('sandboxDenial', () => {
	it('refuses a sandbox token while sandboxes are disabled', () => {
		expect(sandboxDenial({ isSandbox: true, sandboxEnabled: false })).toBe(
			'sandboxes are disabled'
		);
	});

	it('lets sandbox tokens and team tokens through while sandboxes are enabled', () => {
		expect(sandboxDenial({ isSandbox: true, sandboxEnabled: true })).toBeNull();
		expect(sandboxDenial({ isSandbox: false, sandboxEnabled: false })).toBeNull();
	});
});
