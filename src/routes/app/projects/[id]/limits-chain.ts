/**
 * The limits matrix for one environment: rows are settings, columns are the levels
 * that can set them (org, team, project, environment) plus the effective result.
 * Inheritable settings (providers, models, preferred provider, rate, cache TTL) show
 * the value a level sets itself; the effective column is the cascade result, with the
 * level it comes from. Budgets never inherit: each level's ceiling is its own pool,
 * so every set ceiling applies and the effective column shows the strictest one.
 * Everything runs the one cascade in effective-config.ts, so the page cannot
 * disagree with the gateway.
 */
import {
	explainEffectiveConfig,
	type ConfigLayerRow,
	type InstanceDefaults
} from '#lib/features/templates/effective-config.ts';
import {
	formatCacheTtl,
	intersectLists,
	type ConfigSource,
	type ExplainedConfig
} from '#lib/features/templates/effective-config-view.ts';
import { formatUsd } from '#lib/format.ts';

export type MatrixLevelId = 'org' | 'team' | 'project' | 'environment';

export interface MatrixLevel {
	id: MatrixLevelId;
	label: string;
}

export interface MatrixRow {
	key: string;
	label: string;
	/** null = the level does not set this setting; rendered as an empty cell */
	cells: Record<MatrixLevelId, string | null>;
	/** the cascade result for the environment, or the strictest ceiling for budgets */
	effective: string;
	/** the level the effective value comes from; null when no level sets it */
	effectiveFrom: string | null;
	/** numbers are set in mono */
	numeric: boolean;
}

export interface LimitsMatrixInput {
	defaults: InstanceDefaults;
	project: ConfigLayerRow;
	team: (ConfigLayerRow & { name: string }) | null;
	environment: ConfigLayerRow & { name: string };
	providerLabels: Record<string, string>;
}

export interface LimitsMatrix {
	/** the columns to show; the team column is dropped when the project has no team */
	levels: MatrixLevel[];
	rows: MatrixRow[];
	/** the effective result for the environment; tokens narrow it further */
	config: ExplainedConfig;
}

/** The short level name used in "from <level>" labels. */
function levelOf(source: ConfigSource | null): string | null {
	if (!source) return null;
	return source.layer === 'instance' ? 'org' : source.layer;
}

const LEVELS: MatrixLevelId[] = ['org', 'team', 'project', 'environment'];

const isSet = (v: unknown): boolean => v !== null && v !== undefined;

function ceilingUsd(value: string | number | null | undefined): number {
	const usd = Number(value ?? 0);
	return Number.isFinite(usd) && usd > 0 ? usd : 0;
}

/** The strictest of the set ceilings, with the level it comes from. */
function strictest(
	ceilings: { level: MatrixLevelId; usd: number }[],
	unit: 'day' | 'month'
): { value: string; from: string | null } {
	const set = ceilings.filter((c) => c.usd > 0);
	if (set.length === 0) return { value: 'Unlimited', from: null };
	const min = set.reduce((a, b) => (b.usd < a.usd ? b : a));
	return { value: `${formatUsd(min.usd)}/${unit}`, from: min.level };
}

/** One budget row: each level's own ceiling, and the strictest one as the effective value. */
function budgetRow(
	key: string,
	label: string,
	unit: 'day' | 'month',
	ceilings: Record<MatrixLevelId, number>
): MatrixRow {
	const cells = Object.fromEntries(
		LEVELS.map((level) => [
			level,
			ceilings[level] > 0 ? `${formatUsd(ceilings[level])}/${unit}` : null
		])
	) as Record<MatrixLevelId, string | null>;
	const strictestOf = strictest(
		LEVELS.map((level) => ({ level, usd: ceilings[level] })),
		unit
	);
	return {
		key,
		label,
		cells,
		effective: strictestOf.value,
		effectiveFrom: strictestOf.from,
		numeric: true
	};
}

/** Builds the matrix for one environment. */
export function limitsMatrix(input: LimitsMatrixInput): LimitsMatrix {
	const { defaults, providerLabels, team, project, environment } = input;
	const label = (id: string) => providerLabels[id] ?? id;
	const config = explainEffectiveConfig({ environment, project, team, defaults });

	const listCell = (values: string[] | null, format: (v: string[]) => string) =>
		values && values.length > 0 ? format(values) : null;
	const providerCell = (row: ConfigLayerRow | null) =>
		listCell(row?.allowedProviders ?? null, (v) => v.map(label).join(', '));
	const modelCell = (row: ConfigLayerRow | null) =>
		listCell(row?.allowedModels ?? null, (v) => v.join(', '));
	const rateCell = (row: ConfigLayerRow | null) =>
		isSet(row?.rateLimitPerMinute) ? `${row?.rateLimitPerMinute}/min` : null;
	const cacheCell = (row: ConfigLayerRow | null) =>
		isSet(row?.cacheTtlSeconds) ? formatCacheTtl(row?.cacheTtlSeconds ?? 0) : null;
	const preferredCell = (row: ConfigLayerRow | null) =>
		row?.preferredProvider ? label(row.preferredProvider) : null;

	const providersAllowed = intersectLists(config.providers);
	const providersEffective =
		providersAllowed === null
			? 'All providers'
			: providersAllowed.length
				? providersAllowed.map(label).join(', ')
				: 'None';
	const modelsEffective = config.models.length
		? config.models.map((l) => l.values.join(', ')).join(' and ')
		: 'All models';

	const rate = config.rateLimitPerMinute;
	const preferred = config.preferredProvider;
	const cache = config.cacheTtlSeconds;

	const rows: MatrixRow[] = [
		{
			key: 'providers',
			label: 'Providers',
			cells: {
				org: null,
				team: providerCell(team),
				project: providerCell(project),
				environment: providerCell(environment)
			},
			effective: providersEffective,
			effectiveFrom: null,
			numeric: false
		},
		{
			key: 'models',
			label: 'Models',
			cells: {
				org: null,
				team: modelCell(team),
				project: modelCell(project),
				environment: modelCell(environment)
			},
			effective: modelsEffective,
			effectiveFrom: null,
			numeric: false
		},
		{
			key: 'rate',
			label: 'Rate limit',
			cells: {
				org: null,
				team: rateCell(team),
				project: rateCell(project),
				environment: rateCell(environment)
			},
			effective: rate.value > 0 ? `${rate.value}/min` : 'Unlimited',
			effectiveFrom: levelOf(rate.source),
			numeric: true
		},
		{
			key: 'cache',
			label: 'Cache TTL',
			cells: {
				org: formatCacheTtl(defaults.cacheTtlSeconds),
				team: cacheCell(team),
				project: cacheCell(project),
				environment: cacheCell(environment)
			},
			effective: formatCacheTtl(cache.value),
			effectiveFrom: levelOf(cache.source),
			numeric: true
		},
		{
			key: 'preferred',
			label: 'Preferred provider',
			cells: {
				org: null,
				team: preferredCell(team),
				project: preferredCell(project),
				environment: preferredCell(environment)
			},
			effective: preferred.value ? label(preferred.value) : 'No preference',
			effectiveFrom: levelOf(preferred.source),
			numeric: false
		},
		budgetRow('daily', 'Daily budget', 'day', {
			org: ceilingUsd(defaults.dailyBudgetUsd),
			team: ceilingUsd(team?.dailyBudgetUsd),
			project: ceilingUsd(project.dailyBudgetUsd),
			environment: ceilingUsd(environment.dailyBudgetUsd)
		}),
		budgetRow('monthly', 'Monthly budget', 'month', {
			org: ceilingUsd(defaults.monthlyBudgetUsd),
			team: ceilingUsd(team?.monthlyBudgetUsd),
			project: ceilingUsd(project.monthlyBudgetUsd),
			environment: ceilingUsd(environment.monthlyBudgetUsd)
		})
	];

	const levels: MatrixLevel[] = [
		{ id: 'org', label: 'Org' },
		...(team ? [{ id: 'team' as const, label: 'Team' }] : []),
		{ id: 'project', label: 'Project' },
		{ id: 'environment', label: 'Environment' }
	];

	return { levels, rows, config };
}
