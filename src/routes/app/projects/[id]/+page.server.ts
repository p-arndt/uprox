import { modelPatternsError } from '#lib/model-patterns.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { can, visibilityOf } from '#lib/permissions.ts';
import { requireProjectAccess, requireTeamTarget } from '#lib/server/access.ts';
import { getTeam } from '#lib/server/teams.ts';
import {
	deleteProject,
	getProject,
	projectNameTaken,
	PROJECT_NAME_TAKEN,
	updateProject
} from '#lib/server/projects.ts';
import {
	countActiveTokensByEnvironment,
	createEnvironment,
	deleteEnvironment,
	environmentSlugTaken,
	getEnvironment,
	listEnvironments,
	monthSpendByEnvironment,
	updateEnvironment
} from '#lib/server/environments.ts';
import {
	ENVIRONMENT_SLUG_TAKEN,
	isValidEnvironmentSlug,
	slugifyEnvironmentName
} from '#lib/features/environments/environment-slug.ts';
import { getSettings } from '#lib/server/settings.ts';
import { loadOverview } from '#lib/server/overview.ts';
import { listTokens, tokenDailyRequests } from '#lib/server/tokens-admin.ts';
import {
	deleteTokenAction,
	revealTokenAction,
	revokeTokenAction,
	rotateTokenAction,
	updateTokenAction
} from '#lib/server/token-actions.ts';
import { PROVIDERS } from '#lib/server/providers.ts';
import { SANDBOX_TYPE } from '#lib/server/sandbox.ts';
import {
	secretLabel,
	projectFormOptions,
	projectFromForm,
	environmentFromForm
} from '../project-form.server';
import { parseHubTab, pickEnvironment } from './hub.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const visible = visibilityOf(actor);
	const project = await getProject(event.params.id, visible);
	if (!project) error(404, 'Project not found');
	const projectId = project.id;
	const tab = parseHubTab(event.url.searchParams.get('tab'));
	const team = project.teamId ? await getTeam(project.teamId, visible) : null;

	const [options, settings, environments, tokens, envTokens, envSpend] = await Promise.all([
		projectFormOptions(visible),
		getSettings(),
		listEnvironments(projectId),
		listTokens(visible, { projectId }),
		countActiveTokensByEnvironment(projectId),
		monthSpendByEnvironment(projectId)
	]);
	const selected = pickEnvironment(environments, event.url.searchParams.get('env'));
	if (!selected) error(404, 'Environment not found');

	// the overview is the only tab with traffic figures, so the others skip the queries
	const envTokenIds = tokens.filter((t) => t.environmentId === selected.id).map((t) => t.id);
	// 7-day request sparklines for the token rows; only the Tokens tab draws them
	const requestDaily =
		tab === 'tokens' && envTokenIds.length > 0 ? await tokenDailyRequests(envTokenIds) : {};
	const overview =
		tab === 'overview'
			? await loadOverview(visible, new Date(), { projectId, environmentId: selected.id })
			: null;

	return {
		crumb: project.name,
		tab,
		project: {
			id: project.id,
			name: project.name,
			teamId: project.teamId,
			type: project.type,
			description: project.description,
			createdAt: project.createdAt,
			allowedProviders: project.allowedProviders,
			allowedModels: project.allowedModels,
			preferredProvider: project.preferredProvider,
			rateLimitPerMinute: project.rateLimitPerMinute,
			dailyBudgetUsd: project.dailyBudgetUsd,
			monthlyBudgetUsd: project.monthlyBudgetUsd,
			cacheTtlSeconds: project.cacheTtlSeconds
		},
		team: team
			? {
					id: team.id,
					name: team.name,
					allowedProviders: team.allowedProviders,
					allowedModels: team.allowedModels,
					preferredProvider: team.preferredProvider,
					rateLimitPerMinute: team.rateLimitPerMinute,
					dailyBudgetUsd: team.dailyBudgetUsd,
					monthlyBudgetUsd: team.monthlyBudgetUsd,
					cacheTtlSeconds: team.cacheTtlSeconds
				}
			: null,
		environments: environments.map((e) => {
			const secret = e.providerSecretId
				? options.secrets.find((s) => s.id === e.providerSecretId)
				: undefined;
			return {
				id: e.id,
				name: e.name,
				slug: e.slug,
				isDefault: e.isDefault,
				providerSecretId: e.providerSecretId,
				upstreamKeyLabel: secret ? secretLabel(secret) : null,
				tokenCount: envTokens[e.id] ?? 0,
				monthSpendUsd: envSpend[e.id] ?? 0,
				logBodies: e.logBodies,
				allowedProviders: e.allowedProviders,
				allowedModels: e.allowedModels,
				preferredProvider: e.preferredProvider,
				rateLimitPerMinute: e.rateLimitPerMinute,
				dailyBudgetUsd: e.dailyBudgetUsd,
				monthlyBudgetUsd: e.monthlyBudgetUsd,
				cacheTtlSeconds: e.cacheTtlSeconds
			};
		}),
		selectedEnvironmentId: selected.id,
		tokens,
		requestDaily,
		overview,
		budgetThreshold: settings.budgetAlertThresholdPct / 100,
		defaults: options.defaults,
		// the token edit form lists the sandbox lifetime only when sandboxes are on
		sandboxDays: settings.sandboxEnabled ? settings.sandboxTokenTtlDays : undefined,
		providerLabels: Object.fromEntries(Object.values(PROVIDERS).map((p) => [p.id, p.label])),
		templates: options.templates,
		teams: options.teams,
		manageableTeamIds: options.teams
			.filter((t) => can(actor, 'projects:manage', { teamId: t.id }))
			.map((t) => t.id),
		providerSecrets: options.providerSecrets,
		providers: options.providers,
		modelSuggestions: options.modelSuggestions
	};
};

export const actions: Actions = {
	// Named apart from the token actions below, which share this page's routes
	// through the token row and dialogs (update, revoke, delete, reveal).
	updateProject: async (event) => {
		const { project } = await requireProjectAccess(event, event.params.id, 'projects:manage');
		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'updateProject', message: 'Name is required' });
		if (await projectNameTaken(name, event.params.id))
			return fail(409, { action: 'updateProject', message: PROJECT_NAME_TAKEN });
		// a sandbox keeps its type and (absent) team; the form only edits its limits
		const posted = projectFromForm(data);
		const fields =
			project.type === SANDBOX_TYPE ? { ...posted, type: undefined, teamId: undefined } : posted;
		if (fields.teamId && fields.teamId !== project.teamId) {
			await requireTeamTarget(event, fields.teamId, 'projects:manage');
		}
		const modelsError = modelPatternsError(fields.allowedModels ?? []);
		if (modelsError) return fail(400, { action: 'updateProject', message: modelsError });
		await updateProject(event.params.id, { ...fields, name });
		return { action: 'updateProject', success: true };
	},
	deleteProject: async (event) => {
		const { project } = await requireProjectAccess(event, event.params.id, 'projects:manage');
		await deleteProject(project.id);
		// the list page reads this once to confirm the deletion, then drops it from the URL
		redirect(303, `/app/projects?deleted=${encodeURIComponent(project.name)}`);
	},
	createEnvironment: async (event) => {
		await requireProjectAccess(event, event.params.id, 'projects:manage');
		const projectId = event.params.id;
		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'createEnvironment', message: 'Name is required' });
		const fields = environmentFromForm(data);
		const modelsError = modelPatternsError(fields.allowedModels ?? []);
		if (modelsError) return fail(400, { action: 'createEnvironment', message: modelsError });
		const slug = slugifyEnvironmentName(name);
		if (!isValidEnvironmentSlug(slug)) {
			return fail(400, {
				action: 'createEnvironment',
				message: 'The name needs a letter or digit'
			});
		}
		if (await environmentSlugTaken(projectId, slug)) {
			return fail(409, { action: 'createEnvironment', message: ENVIRONMENT_SLUG_TAKEN });
		}
		await createEnvironment(projectId, { ...fields, name, slug });
		return { action: 'createEnvironment', success: true };
	},
	renameEnvironment: async (event) => {
		await requireProjectAccess(event, event.params.id, 'projects:manage');
		const projectId = event.params.id;
		const data = await event.request.formData();
		const id = data.get('id')?.toString() ?? '';
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'renameEnvironment', message: 'Name is required' });
		if (!(await getEnvironment(id, projectId))) {
			return fail(404, { action: 'renameEnvironment', message: 'Environment not found' });
		}
		// name only: the limits and pinned key are left as they are
		await updateEnvironment(projectId, id, { name });
		return { action: 'renameEnvironment', success: true };
	},
	updateEnvironment: async (event) => {
		await requireProjectAccess(event, event.params.id, 'projects:manage');
		const projectId = event.params.id;
		const data = await event.request.formData();
		const id = data.get('id')?.toString() ?? '';
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'updateEnvironment', message: 'Name is required' });
		const fields = environmentFromForm(data);
		const modelsError = modelPatternsError(fields.allowedModels ?? []);
		if (modelsError) return fail(400, { action: 'updateEnvironment', message: modelsError });
		if (!(await getEnvironment(id, projectId))) {
			return fail(404, { action: 'updateEnvironment', message: 'Environment not found' });
		}
		await updateEnvironment(projectId, id, { ...fields, name });
		return { action: 'updateEnvironment', success: true };
	},
	deleteEnvironment: async (event) => {
		await requireProjectAccess(event, event.params.id, 'projects:manage');
		const data = await event.request.formData();
		const id = data.get('id')?.toString() ?? '';
		const result = await deleteEnvironment(event.params.id, id);
		if (!result.ok) {
			const message =
				result.reason === 'default'
					? 'The default environment cannot be deleted'
					: result.reason === 'last'
						? 'A project must keep at least one environment'
						: 'Environment not found';
			return fail(409, { action: 'deleteEnvironment', message });
		}
		return { action: 'deleteEnvironment', success: true };
	},
	setLogBodies: async (event) => {
		await requireProjectAccess(event, event.params.id, 'projects:manage');
		const data = await event.request.formData();
		const id = data.get('id')?.toString() ?? '';
		if (!(await getEnvironment(id, event.params.id))) {
			return fail(404, { action: 'setLogBodies', message: 'Environment not found' });
		}
		await updateEnvironment(event.params.id, id, { logBodies: data.get('logBodies') === 'true' });
		return { action: 'setLogBodies', success: true };
	},
	// token rows and dialogs on the Tokens tab post to these shared handlers
	update: (event) => updateTokenAction(event),
	reveal: (event) => revealTokenAction(event),
	rotate: (event) => rotateTokenAction(event),
	revoke: (event) => revokeTokenAction(event),
	delete: (event) => deleteTokenAction(event)
};
