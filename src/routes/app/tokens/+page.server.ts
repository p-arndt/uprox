import { modelPatternsError } from '#lib/model-patterns.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import {
	listTokens,
	createToken,
	tokenDailyRequests,
	TokenTargetError
} from '#lib/server/tokens-admin.ts';
import {
	deleteTokenAction,
	expiryFromForm,
	revealTokenAction,
	revokeTokenAction,
	rotateTokenAction,
	updateTokenAction
} from '#lib/server/token-actions.ts';
import { listProjects } from '#lib/server/projects.ts';
import { listTeams } from '#lib/server/teams.ts';
import { SANDBOX_CHOICE } from '#lib/features/tokens/token-helpers.ts';
import { listEnvironmentsForProjects } from '#lib/server/environments.ts';
import { knownModelIds, listTemplates } from '#lib/server/templates.ts';
import { getSettings } from '#lib/server/settings.ts';
import { inlineFromForm, splitList } from '#lib/server/parse-config.ts';
import { isOn } from '#lib/server/form.ts';
import { PROVIDERS } from '#lib/server/providers.ts';

export const load: PageServerLoad = async (event) => {
	const actor = await requireOrg(event);
	const visible = visibilityOf(actor);
	const { scope } = await event.parent();
	const [tokens, projects, teams, templates, settings] = await Promise.all([
		listTokens(visible, scope),
		listProjects(visible),
		listTeams(visible),
		listTemplates(),
		getSettings()
	]);
	const environments = await listEnvironmentsForProjects(projects.map((p) => p.id));
	return {
		tokens,
		// gateway requests per token over the last 7 days, for the row sparklines
		requestDaily: await tokenDailyRequests(tokens.map((t) => t.id)),
		projects,
		teams: teams.map((t) => ({ id: t.id, name: t.name })),
		// the scope switcher's pick, which the create dialog starts on
		scope,
		environments,
		templates,
		providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label })),
		recopyDefault: settings.tokensRecopyableDefault,
		// the lifetime of a sandbox token; undefined when sandboxes are off
		sandboxDays: settings.sandboxEnabled ? settings.sandboxTokenTtlDays : undefined,
		// the bottom of the cascade, so the token forms can show what blank fields inherit
		modelSuggestions: await knownModelIds(),
		defaults: {
			cacheTtlSeconds: settings.cacheTtlSeconds,
			dailyBudgetUsd: settings.dailyBudgetUsd ?? 0,
			monthlyBudgetUsd: settings.monthlyBudgetUsd ?? 0
		}
	};
};

export const actions: Actions = {
	create: async (event) => {
		const actor = await requireOrg(event);
		const data = await event.request.formData();
		// blank/absent = let createToken drop the token into the Default project
		const choice = data.get('projectId')?.toString() || undefined;
		const sandbox = choice === SANDBOX_CHOICE;
		const projectId = sandbox ? undefined : choice;
		// blank = the project's default environment (createToken resolves it)
		const environmentId = data.get('environmentId')?.toString() || undefined;
		const name = data.get('name')?.toString().trim();
		if (!name) return fail(400, { action: 'create' as const, message: 'Name is required' });

		const scopes = data.getAll('scopes').map((s) => s.toString());
		const allowedModels = splitList(data.get('allowedModels'));
		const modelsError = modelPatternsError(allowedModels);
		if (modelsError) return fail(400, { action: 'create' as const, message: modelsError });
		// undefined (blank) lets createToken apply the sandbox lifetime or no expiry
		const expiresAt = expiryFromForm(data.get('expiresInDays'));
		// checkbox: present only when ticked. When on, the raw token is stored
		// encrypted so it can be revealed/copied again later.
		const recopyable = isOn(data.get('recopyable'));

		try {
			const { plaintext } = await createToken(actor, {
				projectId,
				sandbox,
				environmentId,
				name,
				scopes,
				allowedModels,
				expiresAt,
				recopyable,
				...inlineFromForm(data)
			});
			// shown immediately; recoverable later only if recopyable was set
			return { action: 'create' as const, created: { name, plaintext, recopyable } };
		} catch (err) {
			if (err instanceof TokenTargetError && err.reason === 'forbidden') {
				return fail(403, { action: 'create' as const, message: err.message });
			}
			return fail(400, {
				action: 'create' as const,
				message: err instanceof Error ? err.message : 'Failed to create token'
			});
		}
	},
	reveal: (event) => revealTokenAction(event),
	rotate: (event) => rotateTokenAction(event),
	update: (event) => updateTokenAction(event),
	revoke: (event) => revokeTokenAction(event),
	delete: (event) => deleteTokenAction(event)
};
