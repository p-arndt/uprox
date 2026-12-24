import { describe, expect, it, vi } from 'vitest';
import { streamed } from '#lib/server/usage-analysis.ts';

describe('streamed', () => {
	it('wraps a resolved value', async () => {
		await expect(streamed(Promise.resolve([1, 2]), [], 'rows')).resolves.toEqual({
			value: [1, 2],
			failed: false
		});
	});

	it('never rejects: a failure resolves to the empty shape and is logged', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(streamed(Promise.reject(new Error('boom')), [], 'rows')).resolves.toEqual({
			value: [],
			failed: true
		});
		expect(log).toHaveBeenCalledOnce();
		log.mockRestore();
	});
});
