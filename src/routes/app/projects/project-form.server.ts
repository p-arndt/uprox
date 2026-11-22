/** Load data and form parsing shared by the project list and detail pages. */
import { knownModelIds, listTemplates } from '#lib/server/templates.ts';
import { listProviderSecrets } from '#lib/server/provider-secrets.ts';
import { inlineFromForm } from '#lib/server/parse-config.ts';
import { PROVIDERS } from '#lib/server/providers.ts';
import { getSettings } from '#lib/server/settings.ts';
import { listTeams } from '#lib/server/teams.ts';
import type { Visibility } from '#lib/server/usage-queries/predicates.ts';

type Secret = Awaited<ReturnType<typeof listProviderSecrets>>[number];

/** "Azure OpenAI — eu-west" or, for an unlabelled key, its masked hint. */
export function secretLabel(s: Pick<Secret, 'provider' | 'label' | 'hint'>) {
	return `${PROVIDERS[s.provider]?.label ?? s.provider} — ${s.label || `••••${s.hint}`}`;
}

/**
 * Everything project-form.svelte needs besides the values themselves, plus the
 * raw secret list so a page can name a pinned key server-side (the picker omits
 * single-key providers, so it can't be used for that lookup).
 */
export async function projectFormOptions(visible: Visibility | null) {
	const [templates, secrets, settings, modelSuggestions, teams] = await Promise.all([
		listTemplates(),
		listProviderSecrets(),
		getSettings(),
		knownModelIds(),
		listTeams(visible)
	]);
	// Options for the per-project "upstream key" picker. Only meaningful where a
	// provider has more than one key (e.g. several Azure resources); single-key
	// providers route automatically, so we leave them out to keep the list short.
	const counts = new Map<string, number>();
	for (const s of secrets) counts.set(s.provider, (counts.get(s.provider) ?? 0) + 1);
	const providerSecrets = secrets
		.filter((s) => (counts.get(s.provider) ?? 0) > 1)
		.map((s) => ({
			id: s.id,
			provider: s.provider,
			providerLabel: PROVIDERS[s.provider]?.label ?? s.provider,
			label: s.label,
			hint: s.hint
		}));
	return {
		templates,
		// the teams the caller can see; the form offers the ones they may manage
		teams: teams.map((t) => ({ id: t.id, name: t.name })),
		providerSecrets,
		secrets,
		providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label })),
		modelSuggestions,
		// the bottom of the cascade, so the form can show what blank fields inherit
		defaults: {
			cacheTtlSeconds: settings.cacheTtlSeconds,
			dailyBudgetUsd: settings.dailyBudgetUsd ?? 0,
			monthlyBudgetUsd: settings.monthlyBudgetUsd ?? 0
		}
	};
}

/** The payload of a submitted environment form, minus the (validated) name and slug. */
export function environmentFromForm(data: FormData) {
	return {
		providerSecretId: data.get('providerSecretId')?.toString() || null,
		...inlineFromForm(data, { includeModels: true })
	};
}

/** The create/update payload of a submitted project form, minus the (validated) name. */
export function projectFromForm(data: FormData) {
	return {
		type: data.get('type')?.toString() || 'app',
		description: data.get('description')?.toString() || null,
		// absent when the team picker is hidden (one team), so the caller's default applies
		teamId: data.get('teamId')?.toString() || undefined,
		...inlineFromForm(data, { includeModels: true })
	};
}
