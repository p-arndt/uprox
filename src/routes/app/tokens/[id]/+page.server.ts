import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { getToken } from '#lib/server/tokens-admin.ts';
import { loadUsageAnalysis } from '#lib/server/usage-analysis.ts';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, machineToken, project, team } from '#lib/server/db/schema.ts';
import { listEnvironmentsForProjects } from '#lib/server/environments.ts';
import { explainEffectiveConfig } from '#lib/server/effective-config.ts';
import { getSettings } from '#lib/server/settings.ts';
import { PROVIDERS } from '#lib/server/providers.ts';
import { listProjects } from '#lib/server/projects.ts';
import { knownModelIds, listTemplates } from '#lib/server/templates.ts';
import { inlineLimitsFromRow } from '#lib/features/templates/inline-limits.ts';
import {
	deleteTokenAction,
	revealTokenAction,
	promoteTokenAction,
	revokeTokenAction,
	rotateTokenAction,
	updateTokenAction
} from '#lib/server/token-actions.ts';
import { listTeams } from '#lib/server/teams.ts';

/**
 * The token's layers of the config cascade (same joins as resolveToken), so the
 * page can show what actually applies and where each value comes from.
 */
async function loadEffectiveSettings(tokenId: string) {
	const [row] = await db
		.select({
			token: machineToken,
			environment: environment,
			project: project,
			team: team
		})
		.from(machineToken)
		.innerJoin(environment, eq(environment.id, machineToken.environmentId))
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.leftJoin(team, eq(team.id, project.teamId))
		.where(eq(machineToken.id, tokenId))
		.limit(1);
	if (!row) return null;
	const instance = await getSettings();
	const defaults = {
		cacheTtlSeconds: instance.cacheTtlSeconds,
		dailyBudgetUsd: instance.dailyBudgetUsd ?? 0,
		monthlyBudgetUsd: instance.monthlyBudgetUsd ?? 0
	};
	return {
		defaults,
		// the edit dialog prefills from these; the secret columns stay server-side
		inlineLimits: inlineLimitsFromRow(row.token),
		config: explainEffectiveConfig({
			token: row.token,
			environment: row.environment,
			project: row.project,
			team: row.team,
			defaults
		})
	};
}

export const load: PageServerLoad = async (event) => {
	const visible = visibilityOf(await requireOrg(event));
	const token = await getToken(event.params.id, visible);
	if (!token) error(404, 'Token not found');
	const [effective, projects, templates, instance] = await Promise.all([
		loadEffectiveSettings(token.id),
		listProjects(visible),
		listTemplates(),
		getSettings()
	]);
	if (!effective) error(404, 'Token not found');
	const environments = await listEnvironmentsForProjects(projects.map((p) => p.id));

	// Same cost-analysis workbench the org page renders, scoped to this token.
	// `project` and `token` are dropped: a token belongs to exactly one project
	// and is itself the scope, so both would collapse to a single row.
	const analysis = await loadUsageAnalysis(event, {
		tokenId: token.id,
		dimensions: ['model', 'provider', 'status', 'line'],
		donutDims: ['model', 'provider', 'status']
	});

	return {
		token: {
			id: token.id,
			name: token.name,
			display: token.display,
			scopes: token.scopes,
			projectId: token.projectId,
			projectName: token.projectName,
			isSandbox: token.ownerUserId !== null,
			environmentId: token.environmentId,
			environmentName: token.environmentName,
			recopyable: token.recopyable,
			createdAt: token.createdAt,
			lastUsedAt: token.lastUsedAt,
			expiresAt: token.expiresAt,
			revokedAt: token.revokedAt
		},
		inlineLimits: effective.inlineLimits,
		effectiveConfig: effective.config,
		defaults: effective.defaults,
		modelSuggestions: await knownModelIds(),
		projects,
		teams: (await listTeams(visible)).map((t) => ({ id: t.id, name: t.name })),
		environments,
		templates,
		// the sandbox choice for the edit form, when sandboxes are on
		sandboxDays: instance.sandboxEnabled ? instance.sandboxTokenTtlDays : undefined,
		providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label })),
		providerLabels: Object.fromEntries(Object.values(PROVIDERS).map((p) => [p.id, p.label])),
		crumb: token.name,
		...analysis
	};
};

export const actions: Actions = {
	reveal: (event) => revealTokenAction(event, event.params.id),
	rotate: (event) => rotateTokenAction(event, event.params.id),
	update: (event) => updateTokenAction(event, event.params.id),
	promote: (event) => promoteTokenAction(event, event.params.id),
	revoke: (event) => revokeTokenAction(event, event.params.id),
	delete: async (event) => {
		const result = await deleteTokenAction(event, event.params.id);
		if (!('success' in result)) return result;
		// this page is gone, so the list shows the confirmation (see ?deleted= there)
		redirect(303, `/app/tokens?deleted=${encodeURIComponent(result.name)}`);
	}
};
