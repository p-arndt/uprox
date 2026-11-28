/**
 * Migration 0026_templates_copy_on_apply, run as shipped on a database at 0025 that
 * holds every kind of template link: a project and a token each with a template
 * whose values are 0 (unlimited), empty allowlists and non-empty allowlists, plus
 * inline values that override a template, and an environment in between.
 *
 * `before` is worked out by hand from the old cascade (token inline, token template,
 * environment inline, project inline, project template, team, instance). Its allowlists
 * are the old per-layer lists, so the comparison is on what they allow: the probes
 * decide every provider and model, and the lists can take a different shape after the
 * merge. The scalar values and budget pools must match exactly.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '#lib/server/db/schema.ts';
import { resolveEffectiveConfig, type EffectiveConfig } from '#lib/server/effective-config.ts';
import { modelAllowed } from '#lib/server/template.ts';

const DRIZZLE_DIR = path.resolve(import.meta.dirname, '../../drizzle');

function statementsOf(tag: string): string[] {
	return readFileSync(path.join(DRIZZLE_DIR, `${tag}.sql`), 'utf8')
		.split('--> statement-breakpoint')
		.map((chunk) => chunk.trim())
		.filter(Boolean);
}

function journal(): { idx: number; tag: string }[] {
	const raw = JSON.parse(readFileSync(path.join(DRIZZLE_DIR, 'meta/_journal.json'), 'utf8'));
	return raw.entries as { idx: number; tag: string }[];
}

const PROVIDER_PROBES = ['openai', 'azure', 'anthropic'];
const MODEL_PROBES = [
	'gpt-4o',
	'GPT-4O',
	'gpt-4o-mini',
	'gpt-3.5-turbo',
	'o1',
	'o1-mini',
	'claude-sonnet-4-6',
	'claude-opus-4-7'
];

/** What a set of allowlists lets through, over the probes. */
function allowedBy(providerLists: string[][], modelLists: string[][]) {
	return {
		providers: PROVIDER_PROBES.filter((p) => providerLists.every((l) => l.includes(p))),
		models: MODEL_PROBES.filter((m) => modelLists.every((l) => modelAllowed(l, m)))
	};
}

/** The scalars and budget pools; they must match exactly. */
function scalarsOf(e: Omit<EffectiveConfig, 'providerLists' | 'modelLists'>) {
	return {
		preferredProvider: e.preferredProvider,
		rateLimitPerMinute: e.rateLimitPerMinute,
		cacheTtlSeconds: e.cacheTtlSeconds,
		tokenBudget: e.tokenBudget,
		environmentBudget: e.environmentBudget,
		projectBudget: e.projectBudget,
		teamBudget: e.teamBudget,
		instanceBudget: e.instanceBudget
	};
}

const budget = (dailyBudgetUsd: number, monthlyBudgetUsd: number) => ({
	dailyBudgetUsd,
	monthlyBudgetUsd
});

/** Hand-computed effective config of each token under the old cascade. */
const BEFORE: Record<
	string,
	{ providerLists: string[][]; modelLists: string[][] } & ReturnType<typeof scalarsOf>
> = {
	// project billing (std), production: the project supplies the providers, the token
	// template (tok-gpt) the model pattern, and the token's own inline rate 10 wins
	ci: {
		providerLists: [['openai', 'azure']],
		modelLists: [['gpt-4o*']],
		preferredProvider: 'azure',
		rateLimitPerMinute: 10,
		cacheTtlSeconds: 60,
		tokenBudget: budget(3, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(5, 50),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// the staging environment's rate 20 is outranked by the token template's 0, which
	// is a set value (unlimited) and so shadows every layer below it; its cache TTL 0 too
	'staging-api': {
		providerLists: [['openai', 'azure']],
		modelLists: [],
		preferredProvider: 'azure',
		rateLimitPerMinute: 0,
		cacheTtlSeconds: 0,
		tokenBudget: budget(0, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(5, 50),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// the token template allows openai and anthropic, the token's inline list anthropic
	// and azure: only anthropic survives. The template's rate 0 shadows project rate 30,
	// and the project template's cache 0 applies. The token's own monthly cap is 20.
	api: {
		providerLists: [
			['anthropic', 'azure'],
			['openai', 'anthropic']
		],
		modelLists: [],
		preferredProvider: null,
		rateLimitPerMinute: 0,
		cacheTtlSeconds: 0,
		tokenBudget: budget(0, 20),
		environmentBudget: budget(0, 0),
		projectBudget: budget(0, 0),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// the token's inline model pattern narrows the project's inline pattern, which in
	// turn narrows the template's list; the template's rate 10 and cache 300 apply
	'chat-only': {
		providerLists: [],
		modelLists: [['gpt-4o-mini'], ['gpt-*'], ['gpt-4o*', 'claude-sonnet-4-6']],
		preferredProvider: null,
		rateLimitPerMinute: 10,
		cacheTtlSeconds: 300,
		tokenBudget: budget(0, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(0, 0),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// the token's azure-only inline list and the token template's openai/anthropic
	// share nothing: no provider is allowed
	disjoint: {
		providerLists: [['azure'], ['openai', 'anthropic'], ['openai', 'azure']],
		modelLists: [],
		preferredProvider: 'azure',
		rateLimitPerMinute: 0,
		cacheTtlSeconds: 60,
		tokenBudget: budget(0, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(5, 50),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// the token's o1* pattern and the template's list share nothing: no model is allowed
	'disjoint-models': {
		providerLists: [],
		modelLists: [
			['o1*'],
			['gpt-4o*', 'claude-sonnet-4-6'],
			['gpt-*'],
			['gpt-4o*', 'claude-sonnet-4-6']
		],
		preferredProvider: null,
		rateLimitPerMinute: 10,
		cacheTtlSeconds: 300,
		tokenBudget: budget(0, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(0, 0),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// case differs but matching is case-insensitive: the lists intersect to gpt-4o*
	'case-insens': {
		providerLists: [['openai']],
		modelLists: [['GPT-4O*'], ['gpt-4o*']],
		preferredProvider: null,
		rateLimitPerMinute: 0,
		cacheTtlSeconds: 60,
		tokenBudget: budget(3, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(0, 0),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	},
	// no template anywhere: only the project's own inline provider list applies
	idle: {
		providerLists: [['openai']],
		modelLists: [],
		preferredProvider: null,
		rateLimitPerMinute: 0,
		cacheTtlSeconds: 60,
		tokenBudget: budget(0, 0),
		environmentBudget: budget(0, 0),
		projectBudget: budget(0, 0),
		teamBudget: budget(0, 0),
		instanceBudget: budget(0, 0)
	}
};

describe('0026_templates_copy_on_apply migration (real SQL)', () => {
	it('keeps every token resolving to the same config after the template links are copied', async () => {
		const client = new PGlite();
		// the database as it stood at 0025
		for (const entry of journal().filter((e) => e.idx < 26)) {
			for (const chunk of statementsOf(entry.tag)) await client.exec(chunk);
		}

		await client.exec(`
			insert into template (name, allowed_providers, allowed_models, preferred_provider,
				rate_limit_per_minute, daily_budget_usd, monthly_budget_usd, cache_ttl_seconds) values
				('std', '{openai,azure}', '{}', 'azure', 60, 5, 100, null),
				('zero', '{}', '{}', null, 0, 0, 0, 0),
				('models', '{}', '{gpt-4o*,claude-sonnet-4-6}', null, 10, 0, 0, 300),
				('tok-p', '{openai,anthropic}', '{}', null, 0, 0, 0, null),
				('tok-gpt', '{}', '{gpt-4o*}', null, 0, 3, 0, null);
			insert into project (name, team_id, template_id, monthly_budget_usd, allowed_providers, rate_limit_per_minute)
				select 'billing', t.id, (select id from template where name = 'std'), 50, null, null
				from team t where t.slug = 'default';
			insert into project (name, team_id, template_id, rate_limit_per_minute)
				select 'zero-limits', t.id, (select id from template where name = 'zero'), 30
				from team t where t.slug = 'default';
			insert into project (name, team_id, template_id, allowed_models)
				select 'models-proj', t.id, (select id from template where name = 'models'), '{gpt-*}'
				from team t where t.slug = 'default';
			insert into project (name, team_id, allowed_providers)
				select 'plain', t.id, '{openai}'
				from team t where t.slug = 'default';
			insert into environment (project_id, name, slug, is_default)
				select id, 'production', 'production', true from project;
			insert into environment (project_id, name, slug, is_default, rate_limit_per_minute)
				select id, 'staging', 'staging', false, 20 from project where name = 'billing';
		`);

		const envOf = async (project: string, name = 'production') =>
			(
				await client.query<{ id: string }>(
					`select e.id from environment e join project p on p.id = e.project_id
					 where p.name = $1 and e.name = $2`,
					[project, name]
				)
			).rows[0]!.id;
		const tpl = async (name: string) =>
			(await client.query<{ id: string }>(`select id from template where name = $1`, [name]))
				.rows[0]!.id;

		const tokens: [string, string, string | null, Record<string, unknown>][] = [
			['ci', 'billing', 'tok-gpt', { rate_limit_per_minute: 10 }],
			['staging-api', 'billing', 'zero', {}],
			['disjoint', 'billing', 'tok-p', { allowed_providers: '{azure}' }],
			[
				'api',
				'zero-limits',
				'tok-p',
				{ allowed_providers: '{anthropic,azure}', monthly_budget_usd: 20 }
			],
			['chat-only', 'models-proj', null, { allowed_models: '{gpt-4o-mini}' }],
			['disjoint-models', 'models-proj', 'models', { allowed_models: '{o1*}' }],
			['case-insens', 'plain', 'tok-gpt', { allowed_models: '{GPT-4O*}' }],
			['idle', 'plain', null, {}]
		];
		for (const [name, projectName, templateName, inline] of tokens) {
			const envName = name === 'staging-api' ? 'staging' : 'production';
			const columns = ['project_id', 'environment_id', 'name', 'display', 'hashed_token'];
			const values: unknown[] = [
				(
					await client.query<{ id: string }>(`select id from project where name = $1`, [
						projectName
					])
				).rows[0]!.id,
				await envOf(projectName, envName),
				name,
				`uprox_${name}`,
				`hash-${name}`
			];
			if (templateName) {
				columns.push('template_id');
				values.push(await tpl(templateName));
			}
			for (const [column, value] of Object.entries(inline)) {
				columns.push(column);
				values.push(value);
			}
			await client.query(
				`insert into machine_token (${columns.join(', ')})
				 values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
				values
			);
		}

		for (const chunk of statementsOf('0026_templates_copy_on_apply')) await client.exec(chunk);

		// the schema reads the sandbox columns too; 0027 only adds them, so the result holds
		for (const chunk of statementsOf('0027_sandbox')) await client.exec(chunk);

		const db = drizzle(client, { schema });
		const rows = await db
			.select({
				token: schema.machineToken,
				environment: schema.environment,
				project: schema.project,
				team: schema.team
			})
			.from(schema.machineToken)
			.innerJoin(schema.environment, eq(schema.environment.id, schema.machineToken.environmentId))
			.innerJoin(schema.project, eq(schema.project.id, schema.machineToken.projectId))
			.leftJoin(schema.team, eq(schema.team.id, schema.project.teamId));

		const resolved = Object.fromEntries(
			rows.map((r) => [
				r.token.name,
				resolveEffectiveConfig({
					token: r.token,
					environment: r.environment,
					project: r.project,
					team: r.team,
					defaults: { cacheTtlSeconds: 60, dailyBudgetUsd: 0, monthlyBudgetUsd: 0 }
				})
			])
		);

		expect(Object.keys(resolved).sort()).toEqual(Object.keys(BEFORE).sort());
		for (const [name, before] of Object.entries(BEFORE)) {
			const after = resolved[name]!;
			expect(scalarsOf(after), name).toEqual(scalarsOf(before));
			expect(allowedBy(after.providerLists, after.modelLists), name).toEqual(
				allowedBy(before.providerLists, before.modelLists)
			);
		}

		// the links are gone from both tables; the templates themselves stay
		const columns = await client.query<{ table_name: string; column_name: string }>(
			`select table_name, column_name from information_schema.columns
			 where column_name = 'template_id' and table_name in ('project', 'machine_token')`
		);
		expect(columns.rows).toEqual([]);
		const templates = await client.query<{ n: number }>(`select count(*)::int as n from template`);
		expect(templates.rows[0]?.n).toBe(5);
	});
});
