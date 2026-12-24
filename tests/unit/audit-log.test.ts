import { describe, expect, it } from 'vitest';
import { parseAuditView, sinceOf, typeOptions } from '#lib/features/audit/audit-filter.ts';
import { auditDetails, auditSentence } from '#lib/features/audit/audit-text.ts';

describe('audit filter', () => {
	it('drops values it does not know', () => {
		const params = new URLSearchParams('q=%20anna%20&type=policy&range=toString');
		expect(parseAuditView(params)).toEqual({ q: 'anna', type: '', range: '' });
		expect(sinceOf('')).toBeUndefined();
		expect(sinceOf('24h', 86_400_000)).toEqual(new Date(0));
	});

	it('offers teams only once there are several', () => {
		expect(typeOptions(true).some((o) => o.value === 'team')).toBe(true);
		expect(typeOptions(false).some((o) => o.value === 'team')).toBe(false);
	});
});

describe('audit text', () => {
	it('says what happened, and shows the raw key of an unknown action', () => {
		expect(auditSentence('member.role', 'anna@example.com', true)).toEqual({
			before: 'gave',
			name: 'anna@example.com',
			after: 'a role'
		});
		expect(auditSentence('policy.create', 'old', true).before).toBe('policy.create');
		expect(auditSentence('team.create', 'Core', false).before).toBe('created group');
	});

	it('names changed fields as the console does', () => {
		expect(auditDetails('team.update', 'monthlyBudgetUsd, name, slug', true)).toBe(
			'Monthly budget, Name'
		);
		expect(auditDetails('connection.update', 'slug, encryptedKey, keyHint, key', true)).toBe(
			'Slug, Key'
		);
		expect(auditDetails('project.create', 'allowedModels', true)).toBe('Allowed models');
		expect(auditDetails('project.update', 'teamId', false)).toBe('Group');
	});

	it('leaves other details as they were written', () => {
		expect(auditDetails('project.delete', '3 tokens revoked', true)).toBe('3 tokens revoked');
		expect(auditDetails('alias.update', 'name, slug', true)).toBe('name, slug');
		expect(auditDetails('token.rotate', null, true)).toBeNull();
	});
});
