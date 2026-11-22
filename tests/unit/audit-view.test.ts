import { describe, expect, it } from 'vitest';
import { actionLabel } from '#lib/audit-view.ts';

describe('actionLabel', () => {
	it('names gateway requests by scope', () => {
		expect(actionLabel('gateway.chat')).toBe('Chat request');
		expect(actionLabel('gateway.embeddings')).toBe('Embeddings request');
	});

	it('names admin actions as noun + past tense', () => {
		expect(actionLabel('token.revoke')).toBe('Token revoked');
		expect(actionLabel('token.promote')).toBe('Token promoted');
		expect(actionLabel('pricing.upsert')).toBe('Model price saved');
		expect(actionLabel('template.delete')).toBe('Template deleted');
		expect(actionLabel('policy.deny')).toBe('Denied by template');
	});

	it('falls back to the raw id for anything unknown', () => {
		expect(actionLabel('gateway.teleport')).toBe('gateway.teleport');
		expect(actionLabel('widget.create')).toBe('widget.create');
		expect(actionLabel('token')).toBe('token');
	});
});
