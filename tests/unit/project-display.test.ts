import { describe, expect, it } from 'vitest';
import {
	actionError,
	deleteProjectDescription,
	partitionTokens,
	projectsSummary,
	projectTypeLabel,
	spendByProjectId
} from '../../src/routes/app/projects/project-display';

describe('deleteProjectDescription', () => {
	it('states how many active tokens get revoked', () => {
		expect(deleteProjectDescription(0)).toMatch(/^This project has no active tokens\./);
		expect(deleteProjectDescription(1)).toMatch(/^1 active token will be revoked/);
		expect(deleteProjectDescription(3)).toMatch(/^3 active tokens will be revoked/);
	});

	it('warns that a deleted Default project comes back empty', () => {
		expect(deleteProjectDescription(2, 'Default')).toMatch(
			/freshly created, empty Default project/
		);
		expect(deleteProjectDescription(2, 'Default')).toMatch(/can't be undone\.$/);
		expect(deleteProjectDescription(2, 'billing')).not.toMatch(/Default/);
		expect(deleteProjectDescription(2, 'default')).not.toMatch(/Default/);
	});
});

describe('projectTypeLabel', () => {
	it('uses the form labels and passes unknown types through', () => {
		expect(projectTypeLabel('app')).toBe('App');
		expect(projectTypeLabel('agent')).toBe('Agent');
		expect(projectTypeLabel('workload')).toBe('Workload');
		expect(projectTypeLabel('batch')).toBe('batch');
	});
});

describe('projectsSummary', () => {
	it('pluralises both halves of the mono meta line', () => {
		expect(projectsSummary(4, 8)).toBe('4 projects · 8 active tokens');
		expect(projectsSummary(1, 1)).toBe('1 project · 1 active token');
		expect(projectsSummary(0, 0)).toBe('0 projects · 0 active tokens');
	});
});

describe('spendByProjectId', () => {
	it('keys cost by project and drops usage of deleted projects', () => {
		expect(
			spendByProjectId([
				{ projectId: 'a', costUsd: 1.5 },
				{ projectId: null, costUsd: 9 },
				{ projectId: 'b', costUsd: 0 }
			])
		).toEqual({ a: 1.5, b: 0 });
	});
});

describe('actionError', () => {
	const failed = { action: 'create', message: 'A project with this name already exists' };

	it('returns the message only for the matching failed action', () => {
		expect(actionError(failed, 'create')).toBe(failed.message);
		expect(actionError(failed, 'update')).toBeUndefined();
		expect(actionError({ action: 'create', success: true }, 'create')).toBeUndefined();
		expect(actionError(null, 'create')).toBeUndefined();
	});

	it('hides a result the user already dismissed', () => {
		expect(actionError(failed, 'create', failed)).toBeUndefined();
		expect(actionError({ ...failed }, 'create', failed)).toBe(failed.message);
	});
});

describe('partitionTokens', () => {
	const past = new Date(Date.now() - 60_000);
	const future = new Date(Date.now() + 60_000);

	it('splits active from revoked and expired, keeping order', () => {
		const tokens = [
			{ id: 'revoked', revokedAt: past, expiresAt: null },
			{ id: 'a1', revokedAt: null, expiresAt: null },
			{ id: 'expired', revokedAt: null, expiresAt: past },
			{ id: 'a2', revokedAt: null, expiresAt: future }
		];
		const { active, inactive } = partitionTokens(tokens);
		expect(active.map((t) => t.id)).toEqual(['a1', 'a2']);
		expect(inactive.map((t) => t.id)).toEqual(['revoked', 'expired']);
	});
});
