import { describe, it, expect } from 'vitest';
import {
	inheritedForProjectForm,
	inheritedForTokenForm,
	type ParentLayerRow,
	type ProjectLayerRow
} from '#lib/features/templates/effective-config.ts';

const defaults = { cacheTtlSeconds: 300, dailyBudgetUsd: 500, monthlyBudgetUsd: 5000 };

const projects: (ProjectLayerRow & { name: string })[] = [
	{
		id: 's-billing',
		name: 'billing',
		teamId: 't-platform',
		allowedProviders: ['openai', 'azure'],
		allowedModels: null,
		preferredProvider: 'azure',
		rateLimitPerMinute: 30,
		dailyBudgetUsd: '20',
		monthlyBudgetUsd: null,
		cacheTtlSeconds: 120
	},
	// only id/name known: missing config columns count as unset
	{ id: 's-bare', name: 'bare' }
];

const environments: ParentLayerRow[] = [
	{ id: 'e-staging', rateLimitPerMinute: 10, cacheTtlSeconds: 0 }
];

const teams: ParentLayerRow[] = [{ id: 't-platform', rateLimitPerMinute: 100 }];

describe('inheritedForTokenForm', () => {
	it('falls through the project inline values, then the instance', () => {
		const i = inheritedForTokenForm({ projectId: 's-billing', projects, defaults });
		expect(i.rateLimitPerMinute).toBe(30);
		expect(i.cacheTtlSeconds).toBe(120);
		expect(i.preferredProvider).toBe('azure');
		expect(i.allowedProviders).toEqual(['openai', 'azure']);
		// token budgets only inherit within the token scope, never the project's
		expect(i.dailyBudgetUsd).toBe(0);
		expect(i.monthlyBudgetUsd).toBe(0);
	});

	it('lets the selected environment override the project', () => {
		const i = inheritedForTokenForm({
			projectId: 's-billing',
			environmentId: 'e-staging',
			projects,
			environments,
			defaults
		});
		expect(i.rateLimitPerMinute).toBe(10);
		expect(i.cacheTtlSeconds).toBe(0);
		expect(i.preferredProvider).toBe('azure');
	});

	it('changes with the selected project', () => {
		const i = inheritedForTokenForm({ projectId: 's-bare', projects, defaults });
		expect(i.rateLimitPerMinute).toBe(0);
		expect(i.cacheTtlSeconds).toBe(300);
		expect(i.allowedProviders).toBeNull();
		expect(i.preferredProvider).toBeNull();
	});

	it('treats a blank or unknown project as contributing nothing', () => {
		for (const projectId of ['', 'gone']) {
			const i = inheritedForTokenForm({ projectId, projects, defaults });
			expect(i.rateLimitPerMinute).toBe(0);
			expect(i.cacheTtlSeconds).toBe(300);
		}
	});
});

describe('inheritedForProjectForm', () => {
	it('shows the instance defaults without a team', () => {
		const i = inheritedForProjectForm({ defaults });
		expect(i.cacheTtlSeconds).toBe(300);
		expect(i.rateLimitPerMinute).toBe(0);
		// the project budget is its own scope; the instance ceiling is not inherited
		expect(i.dailyBudgetUsd).toBe(0);
		expect(i.allowedProviders).toBeNull();
	});

	it('shows the rate limit of the selected team', () => {
		const i = inheritedForProjectForm({ teamId: 't-platform', teams, defaults });
		expect(i.rateLimitPerMinute).toBe(100);
		expect(i.cacheTtlSeconds).toBe(300);
	});
});
