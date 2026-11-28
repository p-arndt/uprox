/**
 * The effective-config cascade. A request's limits and access come from up to
 * five layers, merged field-by-field so you can set a single limit anywhere
 * without duplicating everything else. Priority, most specific first:
 *
 *   token inline  →  environment inline  →  project inline  →  team inline  →  default
 *
 * Templates are not a layer: applying one copies its values into the inline
 * fields of a form, so nothing here refers to them.
 *
 * Two field kinds behave differently:
 *
 *   • Scalar LIMITS (rate limit, cache TTL): the strictest value set on any
 *     layer wins, so a lower layer can tighten but never loosen what it
 *     inherits. For the rate limit 0 means unlimited and is the loosest value;
 *     for the cache TTL 0 means off and is the strictest.
 *
 *   • Scalar PREFERENCE (preferred provider): routing, not a limit. The first
 *     layer that sets a value wins; the provider allowlists still apply.
 *
 *   • Allowlist INTERSECTION (providers, models): every layer that sets a
 *     non-empty allowlist restricts further — a value must satisfy ALL of them.
 *     A token can only narrow, never widen, what its project allows.
 *
 * Budgets are the exception to the cascade: the token cap, the environment
 * ceiling, the project-wide ceiling, the team-wide ceiling and the instance-wide
 * ceiling are different aggregation scopes (one token vs all of an environment's
 * tokens vs all of a project's tokens vs all of a team's projects vs all traffic),
 * so all of them are resolved and all of them are enforced — a request must stay
 * within each that is set; see the gateway. Each budget is its own pool with no
 * cascade: the instance budget is a single value from the settings singleton,
 * carried straight through.
 *
 * explainEffectiveConfig is the one implementation; it also records which layer
 * supplied each value so the UI can show where a limit comes from. It lives
 * outside $lib/server and only depends on plain data so the forms can run the
 * same cascade in the browser while the user changes their selections.
 */
import {
	toInheritedLimits,
	type ConfigSource,
	type ExplainedConfig,
	type InheritedLimits,
	type Sourced,
	type SourcedBudget,
	type SourcedList
} from '#lib/features/templates/effective-config-view.ts';

export interface InstanceDefaults {
	cacheTtlSeconds: number;
	/** instance-wide spend ceilings (0 = unlimited); summed across all traffic. */
	dailyBudgetUsd: number;
	monthlyBudgetUsd: number;
}

/** Coerce a possibly-string numeric column to a number, treating null as unset. */
function num(v: string | number | null | undefined): number | undefined {
	if (v === null || v === undefined) return undefined;
	const n = Number(v);
	return Number.isFinite(n) ? n : undefined;
}

/**
 * The config columns every layer shares. Structural so a caller can pass a
 * partial select; `name` feeds the provenance labels.
 */
export interface ConfigLayerRow {
	name?: string | null;
	allowedProviders: string[] | null;
	allowedModels: string[] | null;
	preferredProvider: string | null;
	rateLimitPerMinute: number | null;
	dailyBudgetUsd: string | null;
	monthlyBudgetUsd: string | null;
	cacheTtlSeconds: number | null;
}

/**
 * Input for {@link explainEffectiveConfig}. Without a token it explains a
 * project (or an environment) on its own: environment inline → project inline →
 * team inline → instance default.
 */
export interface ExplainInput {
	token?: ConfigLayerRow | null;
	environment?: ConfigLayerRow | null;
	project: ConfigLayerRow;
	/** the project's team; sits between the project and the instance defaults */
	team?: ConfigLayerRow | null;
	defaults: InstanceDefaults;
}

type Layer = { row: ConfigLayerRow; source: ConfigSource };

const layer = (
	kind: ConfigSource['layer'],
	row: ConfigLayerRow | null | undefined
): Layer | null => (row ? { row, source: { layer: kind, name: row.name ?? null } } : null);

const present = (layers: (Layer | null)[]): Layer[] => layers.filter((l): l is Layer => !!l);

/** First layer (in order) whose picked value is set, with that layer as source. */
function firstSourced<T>(
	layers: Layer[],
	pick: (row: ConfigLayerRow) => T | null | undefined
): Sourced<T> | undefined {
	for (const l of layers) {
		const v = pick(l.row);
		if (v !== null && v !== undefined) return { value: v, source: l.source };
	}
	return undefined;
}

/** A numeric field's first set value; null columns and non-numbers are skipped. */
function firstNumber(
	layers: Layer[],
	pick: (row: ConfigLayerRow) => string | number | null | undefined
): Sourced<number> | undefined {
	return firstSourced(layers, (row) => num(pick(row)));
}

/**
 * The strictest set value of a numeric limit across all layers, with the layer
 * that imposes it (the most specific one on a tie). With `zeroIsUnlimited`, 0
 * loses to any positive value; otherwise the smallest value wins outright.
 */
function strictestNumber(
	layers: Layer[],
	pick: (row: ConfigLayerRow) => string | number | null | undefined,
	zeroIsUnlimited: boolean
): Sourced<number> | undefined {
	let best: Sourced<number> | undefined;
	for (const l of layers) {
		const v = num(pick(l.row));
		if (v === undefined) continue;
		const stricter = !best
			? true
			: zeroIsUnlimited
				? v > 0 && (best.value === 0 || v < best.value)
				: v < best.value;
		if (stricter) best = { value: v, source: l.source };
	}
	return best;
}

/** Non-empty allowlists in cascade order (order is cosmetic — all apply). */
function sourcedLists(
	layers: Layer[],
	pick: (row: ConfigLayerRow) => string[] | null | undefined
): SourcedList[] {
	return layers.flatMap((l) => {
		const values = pick(l.row);
		return Array.isArray(values) && values.length > 0 ? [{ values, source: l.source }] : [];
	});
}

/** One budget scope: its inline value; unset = 0 (unlimited). */
function resolveBudget(layers: Layer[]): SourcedBudget {
	return {
		daily: firstNumber(layers, (r) => r.dailyBudgetUsd) ?? { value: 0, source: null },
		monthly: firstNumber(layers, (r) => r.monthlyBudgetUsd) ?? { value: 0, source: null }
	};
}

/**
 * The effective config with the layer each value came from. Pure; the single
 * implementation of the cascade (resolveEffectiveConfig projects it to values).
 */
export function explainEffectiveConfig(input: ExplainInput): ExplainedConfig {
	const { defaults } = input;
	const tokenLayer = layer('token', input.token);
	const environmentLayer = layer('environment', input.environment);
	// the project always exists, so its layer is never absent
	const projectLayer: Layer = {
		row: input.project,
		source: { layer: 'project', name: input.project.name ?? null }
	};
	const teamLayer = layer('team', input.team);
	// most specific first; the order decides the preferred provider and limit ties
	const all = present([tokenLayer, environmentLayer, projectLayer, teamLayer]);
	const instance: ConfigSource = { layer: 'instance', name: null };

	return {
		providers: sourcedLists(all, (r) => r.allowedProviders),
		models: sourcedLists(all, (r) => r.allowedModels),
		preferredProvider: firstSourced(all, (r) => r.preferredProvider) ?? {
			value: null,
			source: null
		},
		rateLimitPerMinute: strictestNumber(all, (r) => r.rateLimitPerMinute, true) ?? {
			value: 0,
			source: null
		},
		// the instance value is a default, not a ceiling: it applies only when no layer sets one
		cacheTtlSeconds: strictestNumber(all, (r) => r.cacheTtlSeconds, false) ?? {
			value: defaults.cacheTtlSeconds,
			source: instance
		},
		// a token-level cap only exists when a token is in scope
		tokenBudget: tokenLayer ? resolveBudget([tokenLayer]) : null,
		// an environment pool only exists when an environment is in scope
		environmentBudget: environmentLayer ? resolveBudget([environmentLayer]) : null,
		projectBudget: resolveBudget([projectLayer]),
		// a team pool only exists when the project has a team in scope
		teamBudget: teamLayer ? resolveBudget([teamLayer]) : null,
		// not a cascade — a single instance-wide value carried straight through
		instanceBudget: {
			daily: { value: defaults.dailyBudgetUsd, source: instance },
			monthly: { value: defaults.monthlyBudgetUsd, source: instance }
		}
	};
}

/** A layer with no inline values set, keeping its name for provenance labels. */
export const blankLayer = (name: string | null = null): ConfigLayerRow => ({
	name,
	allowedProviders: null,
	allowedModels: null,
	preferredProvider: null,
	rateLimitPerMinute: null,
	dailyBudgetUsd: null,
	monthlyBudgetUsd: null,
	cacheTtlSeconds: null
});

/**
 * What a layer's inline fields fall back to when left blank: the cascade with
 * that layer's inline values cleared. Feed the result through toInheritedLimits
 * for the limits form.
 */
export function explainInherited(
	input: ExplainInput,
	scope: 'token' | 'environment' | 'project' | 'team'
): ExplainedConfig {
	if (scope === 'project') {
		return explainEffectiveConfig({
			project: blankLayer(input.project.name),
			team: input.team,
			defaults: input.defaults
		});
	}
	if (scope === 'team') {
		return explainEffectiveConfig({
			project: blankLayer(),
			defaults: input.defaults
		});
	}
	if (scope === 'environment') {
		return explainEffectiveConfig({
			...input,
			environment: input.environment ? blankLayer(input.environment.name) : input.environment
		});
	}
	return explainEffectiveConfig({
		...input,
		token: input.token ? blankLayer(input.token.name) : input.token
	});
}

/**
 * A project row as the forms receive it: its inline layer plus its team. Config
 * columns are optional so callers holding only id/name still type-check; a
 * missing column counts as unset.
 */
export type ProjectLayerRow = Partial<ConfigLayerRow> & {
	id: string;
	teamId?: string | null;
};
/** A parent row (team or environment) as the forms receive it (same partial rule). */
export type ParentLayerRow = Partial<ConfigLayerRow> & { id: string };

function byId<T extends { id: string }>(
	rows: T[],
	id: string | null | undefined
): (T & ConfigLayerRow) | null {
	const row = id ? rows.find((r) => r.id === id) : undefined;
	return row ? { ...blankLayer(), ...row } : null;
}

/**
 * What a token form's blank fields inherit for the currently selected
 * environment and project. An unknown or blank id (the server will create the
 * Default project, or use its production environment) contributes nothing, so
 * only the team and instance defaults apply.
 */
export function inheritedForTokenForm(sel: {
	projectId: string;
	environmentId?: string;
	projects: ProjectLayerRow[];
	environments?: ParentLayerRow[];
	teams?: ParentLayerRow[];
	defaults: InstanceDefaults;
}): InheritedLimits {
	const project = byId(sel.projects, sel.projectId);
	const config = explainInherited(
		{
			token: blankLayer(),
			environment: byId(sel.environments ?? [], sel.environmentId),
			project: project ?? blankLayer(),
			team: byId(sel.teams ?? [], project?.teamId),
			defaults: sel.defaults
		},
		'token'
	);
	return toInheritedLimits(config, 'token');
}

/**
 * What an environment form's blank fields inherit: the project's inline limits,
 * its team, then the instance defaults.
 */
export function inheritedForEnvironmentForm(sel: {
	project: ProjectLayerRow;
	teams?: ParentLayerRow[];
	defaults: InstanceDefaults;
}): InheritedLimits {
	const config = explainInherited(
		{
			environment: blankLayer(),
			project: { ...blankLayer(), ...sel.project },
			team: byId(sel.teams ?? [], sel.project.teamId),
			defaults: sel.defaults
		},
		'environment'
	);
	return toInheritedLimits(config, 'environment');
}

/** What a team form's blank fields inherit: a team sits directly under the org, so the instance defaults. */
export function inheritedForTeamForm(sel: { defaults: InstanceDefaults }): InheritedLimits {
	const config = explainInherited({ project: blankLayer(), defaults: sel.defaults }, 'team');
	return toInheritedLimits(config, 'team');
}

/** What a project form's blank fields inherit: its team, then the instance defaults. */
export function inheritedForProjectForm(sel: {
	teamId?: string;
	teams?: ParentLayerRow[];
	defaults: InstanceDefaults;
}): InheritedLimits {
	const config = explainInherited(
		{
			project: blankLayer(),
			team: byId(sel.teams ?? [], sel.teamId),
			defaults: sel.defaults
		},
		'project'
	);
	return toInheritedLimits(config, 'project');
}
