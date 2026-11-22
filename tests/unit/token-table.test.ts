import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/lib/features/tokens/tokens';
import {
	groupTokens,
	hiddenRevokedCount,
	matchesQuery,
	matchesStatus,
	TOKEN_SORTERS
} from '../../src/lib/features/tokens/token-table';

const past = new Date(Date.now() - 86_400_000).toISOString();

function token(over: Partial<Token>): Token {
	return {
		id: over.name ?? 'id',
		name: 'tok',
		display: 'upx_abc…wxyz',
		scopes: [],
		allowedModels: [],
		projectId: 'svc-default',
		projectName: 'Default',
		isSandbox: false,
		environmentId: 'env-default',
		environmentName: 'production',
		allowedProviders: null,
		preferredProvider: null,
		rateLimitPerMinute: null,
		dailyBudgetUsd: null,
		monthlyBudgetUsd: null,
		cacheTtlSeconds: null,
		recopyable: false,
		lastUsedAt: null,
		expiresAt: null,
		revokedAt: null,
		createdAt: past,
		...over
	};
}

const active = token({ name: 'active' });
const expired = token({ name: 'expired', expiresAt: past });
const revoked = token({ name: 'revoked', revokedAt: past });

describe('matchesStatus', () => {
	it('hides only revoked tokens by default', () => {
		const all = [active, expired, revoked];
		expect(all.filter((t) => matchesStatus(t, 'current')).map((t) => t.name)).toEqual([
			'active',
			'expired'
		]);
		expect(all.filter((t) => matchesStatus(t, 'all'))).toHaveLength(3);
	});

	it('narrows to a single lifecycle state', () => {
		expect(matchesStatus(expired, 'expired')).toBe(true);
		expect(matchesStatus(expired, 'active')).toBe(false);
		expect(matchesStatus(revoked, 'revoked')).toBe(true);
	});
});

describe('matchesQuery', () => {
	it('matches project, environment, scopes and model patterns', () => {
		const t = token({
			projectName: 'Billing',
			environmentName: 'staging',
			scopes: ['embeddings'],
			allowedModels: ['gpt-4o*']
		});
		expect(matchesQuery(t, 'billing')).toBe(true);
		expect(matchesQuery(t, 'staging')).toBe(true);
		expect(matchesQuery(t, 'embeddings')).toBe(true);
		expect(matchesQuery(t, 'gpt-4o')).toBe(true);
		expect(matchesQuery(t, 'realtime')).toBe(false);
	});
});

describe('groupTokens', () => {
	it('returns one unlabeled group when not grouping', () => {
		expect(groupTokens([active, revoked], 'none')).toEqual([
			{ key: 'all', label: '', tokens: [active, revoked] }
		]);
	});

	it('groups by project, sorted by name, keeping row order and the project id', () => {
		const a = token({ name: 'a', projectId: 's2', projectName: 'Zeta' });
		const b = token({ name: 'b', projectId: 's1', projectName: 'Alpha' });
		const c = token({ name: 'c', projectId: 's2', projectName: 'Zeta' });
		const groups = groupTokens([a, b, c], 'project');
		expect(groups.map((g) => [g.label, g.projectId, g.tokens.map((t) => t.name)])).toEqual([
			['Alpha', 's1', ['b']],
			['Zeta', 's2', ['a', 'c']]
		]);
	});

	it('orders status groups by lifecycle, not alphabetically', () => {
		expect(groupTokens([revoked, expired, active], 'status').map((g) => g.label)).toEqual([
			'active',
			'expired',
			'revoked'
		]);
	});
});

describe('TOKEN_SORTERS', () => {
	it('sorts never-used tokens before used ones on last used ascending', () => {
		const used = token({ name: 'used', lastUsedAt: past });
		expect([used, active].sort(TOKEN_SORTERS.lastUsed).map((t) => t.name)).toEqual([
			'active',
			'used'
		]);
	});

	it('breaks project ties by token name', () => {
		const b = token({ name: 'b', projectName: 'S' });
		const a = token({ name: 'a', projectName: 'S' });
		expect([b, a].sort(TOKEN_SORTERS.project).map((t) => t.name)).toEqual(['a', 'b']);
	});
});

describe('hiddenRevokedCount', () => {
	const all = [active, expired, revoked, token({ name: 'revoked2', revokedAt: past })];

	it('counts the revoked tokens the default filter hides', () => {
		expect(hiddenRevokedCount(all, 'current')).toBe(2);
	});

	it('reports nothing once the user picked a status filter themselves', () => {
		expect(hiddenRevokedCount(all, 'all')).toBe(0);
		expect(hiddenRevokedCount(all, 'revoked')).toBe(0);
		expect(hiddenRevokedCount(all, 'active')).toBe(0);
	});
});
