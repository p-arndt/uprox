/**
 * Server entry point for the effective-config cascade. The cascade itself is
 * pure and lives in $lib/features/templates/effective-config so the forms can run
 * it in the browser; this module adds the DB-row typed resolver the gateway uses.
 */
import type { project, environment, machineToken, team } from '#lib/server/db/schema.ts';
import {
	explainEffectiveConfig,
	type InstanceDefaults
} from '#lib/features/templates/effective-config.ts';
import type { SourcedBudget } from '#lib/features/templates/effective-config-view.ts';

export {
	explainEffectiveConfig,
	explainInherited,
	type ConfigLayerRow,
	type ExplainInput,
	type InstanceDefaults
} from '#lib/features/templates/effective-config.ts';

type ProjectRow = typeof project.$inferSelect;
type EnvironmentRow = typeof environment.$inferSelect;
type TokenRow = typeof machineToken.$inferSelect;
type TeamRow = typeof team.$inferSelect;

export interface ResolvedBudget {
	dailyBudgetUsd: number;
	monthlyBudgetUsd: number;
}

export interface EffectiveConfig {
	/**
	 * Every non-empty provider allowlist across the layers. A request's provider
	 * must appear in ALL of them (intersection). Empty array = no restriction.
	 */
	providerLists: string[][];
	/** Same intersection semantics for model patterns (trailing "*" prefix glob). */
	modelLists: string[][];
	/** Preferred backend for shared model namespaces (OpenAI vs Azure), or null. */
	preferredProvider: string | null;
	/** requests/min; 0 = unlimited. */
	rateLimitPerMinute: number;
	/** resolved cache TTL in seconds (already merged with the instance default). */
	cacheTtlSeconds: number;
	/** this token's personal spend cap (a budget of 0 in a field = unlimited). */
	tokenBudget: ResolvedBudget;
	/** the environment-wide spend ceiling across all of its tokens (0 when none). */
	environmentBudget: ResolvedBudget;
	/** the project-wide spend ceiling across all of its tokens. */
	projectBudget: ResolvedBudget;
	/** the team-wide spend ceiling across all of its projects (0 when none). */
	teamBudget: ResolvedBudget;
	/** the instance-wide ceiling across every project and token. */
	instanceBudget: ResolvedBudget;
}

export interface ResolveInput {
	token: TokenRow;
	/** the environment the token belongs to */
	environment: EnvironmentRow;
	project: ProjectRow;
	/** the project's team, or null for a project without one (sandboxes, later) */
	team?: TeamRow | null;
	defaults: InstanceDefaults;
}

const budgetValues = (b: SourcedBudget | null): ResolvedBudget => ({
	dailyBudgetUsd: b?.daily.value ?? 0,
	monthlyBudgetUsd: b?.monthly.value ?? 0
});

/**
 * Merge the config layers into a single effective config for a request.
 * Pure and side-effect free — unit-tested in tests/unit/effective-config.test.ts.
 */
export function resolveEffectiveConfig(input: ResolveInput): EffectiveConfig {
	const e = explainEffectiveConfig(input);
	return {
		providerLists: e.providers.map((l) => l.values),
		modelLists: e.models.map((l) => l.values),
		preferredProvider: e.preferredProvider.value,
		rateLimitPerMinute: e.rateLimitPerMinute.value,
		cacheTtlSeconds: e.cacheTtlSeconds.value,
		// always present: the input carries a token
		tokenBudget: budgetValues(e.tokenBudget),
		// always present: the input carries an environment
		environmentBudget: budgetValues(e.environmentBudget),
		projectBudget: budgetValues(e.projectBudget),
		teamBudget: budgetValues(e.teamBudget),
		instanceBudget: budgetValues(e.instanceBudget)
	};
}
