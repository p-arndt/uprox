/**
 * Migration 0022_environments, run as shipped. The fixture is built on the schema as
 * it stood after 0021 (projects pin a provider key, tokens hang off projects). The
 * key moves to each project's production environment, and audit rows are attributed
 * to it. The effective config of every token is checked by the 0024 migration test,
 * which covers the cascade as it stands after the template layers are gone.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const DRIZZLE_DIR = path.resolve(import.meta.dirname, '../../drizzle');

interface JournalEntry {
	idx: number;
	tag: string;
}

/** The SQL chunks of one migration file, in order (drizzle's statement breakpoints). */
function statementsOf(tag: string): string[] {
	return readFileSync(path.join(DRIZZLE_DIR, `${tag}.sql`), 'utf8')
		.split('--> statement-breakpoint')
		.map((chunk) => chunk.trim())
		.filter(Boolean);
}

function journal(): JournalEntry[] {
	const raw = JSON.parse(readFileSync(path.join(DRIZZLE_DIR, 'meta/_journal.json'), 'utf8'));
	return raw.entries as JournalEntry[];
}

const HASH = (name: string) => `hash-${name}`;

describe('0022_environments migration (real SQL)', () => {
	it('keeps every token and audit row resolving to the same config and pinned key', async () => {
		const client = new PGlite();

		// 1. Bring the database to the schema as it was before 0022.
		for (const entry of journal().filter((e) => e.idx < 22)) {
			for (const chunk of statementsOf(entry.tag)) await client.exec(chunk);
		}

		// 2. Pre-migration fixture.
		const [secret] = (
			await client.query<{ id: string }>(
				`insert into provider_secret (provider, label, encrypted_secret, hint)
				 values ('openai', 'EU', 'cipher', 'abcd') returning id`
			)
		).rows;
		const [presetP] = (
			await client.query<{ id: string }>(
				`insert into template (name, allowed_providers, preferred_provider, rate_limit_per_minute,
					daily_budget_usd, monthly_budget_usd)
				 values ('Standard', '{openai,azure}', 'azure', 60, 5, 100) returning id`
			)
		).rows;
		const [presetQ] = (
			await client.query<{ id: string }>(
				`insert into template (name, allowed_providers, rate_limit_per_minute)
				 values ('Open', '{openai}', 0) returning id`
			)
		).rows;
		// billing: preset P, a model allowlist, a monthly ceiling of 50 and a pinned key
		const [billing] = (
			await client.query<{ id: string }>(
				`insert into project (name, template_id, allowed_models, monthly_budget_usd, provider_secret_id)
				 values ('billing', $1, '{gpt-*}', 50, $2) returning id`,
				[presetP!.id, secret!.id]
			)
		).rows;
		// plain: nothing set, so it inherits only the instance defaults
		const [plain] = (
			await client.query<{ id: string }>(`insert into project (name) values ('plain') returning id`)
		).rows;

		// ci: inline rate limit 10 and a daily cap of 1, under the project's preset
		const [tokenCi] = (
			await client.query<{ id: string }>(
				`insert into machine_token (project_id, name, display, hashed_token, rate_limit_per_minute, daily_budget_usd)
				 values ($1, 'ci', 'uprox_ci', $2, 10, 1) returning id`,
				[billing!.id, HASH('ci')]
			)
		).rows;
		// api: its own preset Q (allows only openai, no rate limit) and a monthly cap of 20
		await client.query(
			`insert into machine_token (project_id, name, display, hashed_token, template_id, monthly_budget_usd)
			 values ($1, 'api', 'uprox_api', $2, $3, 20)`,
			[billing!.id, HASH('api'), presetQ!.id]
		);
		// idle: a token on the plain project
		await client.query(
			`insert into machine_token (project_id, name, display, hashed_token) values ($1, 'idle', 'uprox_idle', $2)`,
			[plain!.id, HASH('idle')]
		);

		// spend: two rows on billing (one whose token is gone), one on plain
		await client.query(
			`insert into audit_log (project_id, token_id, action, status, cost_usd)
			 values ($1, $2, 'gateway.chat', 'ok', 0.5), ($1, null, 'gateway.chat', 'ok', 1.25),
			        ($3, null, 'gateway.chat', 'ok', 0.1)`,
			[billing!.id, tokenCi!.id, plain!.id]
		);

		// 3. Run the migration exactly as shipped.
		for (const chunk of statementsOf('0022_environments')) await client.exec(chunk);
		// 0023 leaves the environments and the config untouched
		for (const chunk of statementsOf('0023_teams')) await client.exec(chunk);

		// Every token now sits in its project's production environment, which is the
		// default and carries the key the project used to pin.
		const envs = await client.query<{
			id: string;
			project_id: string;
			name: string;
			is_default: boolean;
			provider_secret_id: string | null;
			monthly_budget_usd: string | null;
		}>(
			`select id, project_id, name, is_default, provider_secret_id, monthly_budget_usd from environment`
		);
		expect(envs.rows).toHaveLength(2);
		expect(envs.rows.every((e) => e.name === 'production' && e.is_default)).toBe(true);
		const billingEnv = envs.rows.find((e) => e.project_id === billing!.id);
		// the pinned key moved down from the project; the environment starts with no
		// limits of its own, so the cascade is unchanged
		expect(billingEnv).toMatchObject({ provider_secret_id: secret!.id, monthly_budget_usd: null });

		// Audit rows are attributed to the production environment of their project,
		// including the row whose token was deleted.
		const audit = await client.query<{ project_id: string; environment_id: string }>(
			`select project_id, environment_id from audit_log order by cost_usd`
		);
		const billingRows = audit.rows.filter((r) => r.project_id === billing!.id);
		expect(billingRows.map((r) => r.environment_id)).toEqual([billingEnv!.id, billingEnv!.id]);
		const plainEnv = envs.rows.find((e) => e.project_id === plain!.id);
		expect(audit.rows.find((r) => r.project_id === plain!.id)?.environment_id).toBe(plainEnv!.id);
	});
});
