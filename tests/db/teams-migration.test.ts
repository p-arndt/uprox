/**
 * Migration 0023_teams, run as shipped on a database that holds the pre-team data:
 * one owner, one admin, one member, a settings row with both member toggles on,
 * projects with limits and spend. The expectations are worked out by hand from the
 * fixture. The token's effective config is the same before and after the migration,
 * because the team layer starts with every inline value NULL.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '#lib/server/db/schema.ts';
import { resolveEffectiveConfig } from '#lib/server/effective-config.ts';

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

describe('0023_teams migration (real SQL)', () => {
	it('puts every project in the Default team, maps roles and flags, and keeps effective configs', async () => {
		const client = new PGlite();
		// the database as it stood before the environments and teams migrations
		for (const entry of journal().filter((e) => e.idx < 22)) {
			for (const chunk of statementsOf(entry.tag)) await client.exec(chunk);
		}

		// fixture: an owner, an admin and a member; both member toggles on
		await client.query(`insert into settings (id, members_can_manage_tokens, members_can_manage_services)
			values (1, true, false)`);
		await client.query(`insert into "user" (id, name, email, role) values
			('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner@example.com', 'owner'),
			('00000000-0000-0000-0000-0000000000a2', 'Admin', 'admin@example.com', 'admin'),
			('00000000-0000-0000-0000-0000000000a3', 'Member', 'member@example.com', 'member')`);
		// billing: a model allowlist and a monthly ceiling of 50; plain: no limits at all
		const [billing] = (
			await client.query<{ id: string }>(
				`insert into project (name, allowed_models, monthly_budget_usd)
				 values ('billing', '{gpt-*}', 50) returning id`
			)
		).rows;
		const [plain] = (
			await client.query<{ id: string }>(`insert into project (name) values ('plain') returning id`)
		).rows;
		// ci: rate 10 per minute and a daily cap of 1, both on the token
		const [ci] = (
			await client.query<{ id: string }>(
				`insert into machine_token (project_id, name, display, hashed_token, rate_limit_per_minute, daily_budget_usd)
				 values ($1, 'ci', 'uprox_ci', 'hash-ci', 10, 1) returning id`,
				[billing!.id]
			)
		).rows;
		await client.query(
			`insert into audit_log (project_id, action, status, cost_usd)
			 values ($1, 'gateway.chat', 'ok', 0.5), ($2, 'gateway.chat', 'ok', 0.25)`,
			[billing!.id, plain!.id]
		);
		// an org-level admin action with no project
		await client.query(`insert into audit_log (action, status) values ('pricing.update', 'ok')`);

		for (const chunk of statementsOf('0022_environments')) await client.exec(chunk);
		for (const chunk of statementsOf('0023_teams')) await client.exec(chunk);

		// the schema reads the sandbox columns too; 0025 only adds them, so the result holds
		for (const chunk of statementsOf('0025_sandbox')) await client.exec(chunk);

		const db = drizzle(client, { schema });

		// one Default team, with the two toggles copied as flags
		const [defaultTeam] = await db
			.select()
			.from(schema.team)
			.where(eq(schema.team.slug, 'default'));
		expect(defaultTeam).toMatchObject({
			name: 'Default',
			membersCanCreateTokens: true,
			membersCanManageProjects: false
		});
		expect(await db.select().from(schema.team)).toHaveLength(1);

		// owner and admin are team admins, the member a plain member
		const memberships = await db
			.select({ email: schema.user.email, role: schema.teamMember.role })
			.from(schema.teamMember)
			.innerJoin(schema.user, eq(schema.user.id, schema.teamMember.userId))
			.orderBy(schema.user.email);
		expect(memberships).toEqual([
			{ email: 'admin@example.com', role: 'admin' },
			{ email: 'member@example.com', role: 'member' },
			{ email: 'owner@example.com', role: 'admin' }
		]);

		// every project belongs to Default; audit rows carry the project's team
		const projects = await db.select().from(schema.project);
		expect(projects.map((p) => p.teamId)).toEqual([defaultTeam!.id, defaultTeam!.id]);
		// columns only: this database stops at 0023, before later migrations add columns
		const audit = await db
			.select({ projectId: schema.auditLog.projectId, teamId: schema.auditLog.teamId })
			.from(schema.auditLog);
		expect(audit.filter((a) => a.projectId).map((a) => a.teamId)).toEqual([
			defaultTeam!.id,
			defaultTeam!.id
		]);
		expect(audit.find((a) => !a.projectId)?.teamId).toBeNull();

		// the two member toggles are gone from settings
		const columns = await client.query<{ column_name: string }>(
			`select column_name from information_schema.columns where table_name = 'settings'`
		);
		expect(columns.rows.map((c) => c.column_name)).not.toContain('members_can_manage_tokens');
		expect(columns.rows.map((c) => c.column_name)).not.toContain('members_can_manage_services');

		// effective config of ci, hand-computed: rate 10 (token), token cap daily 1,
		// project cap monthly 50, the project's model allowlist, instance cache TTL 60,
		// and a team pool with no ceiling (every inline value is NULL)
		const [row] = await db
			.select({
				token: schema.machineToken,
				environment: schema.environment,
				project: schema.project,
				team: schema.team
			})
			.from(schema.machineToken)
			.innerJoin(schema.environment, eq(schema.environment.id, schema.machineToken.environmentId))
			.innerJoin(schema.project, eq(schema.project.id, schema.machineToken.projectId))
			.leftJoin(schema.team, eq(schema.team.id, schema.project.teamId))
			.where(eq(schema.machineToken.id, ci!.id));
		const effective = resolveEffectiveConfig({
			token: row!.token,
			environment: row!.environment,
			project: row!.project,
			team: row!.team,
			defaults: { cacheTtlSeconds: 60, dailyBudgetUsd: 0, monthlyBudgetUsd: 0 }
		});
		expect(effective).toMatchObject({
			providerLists: [],
			modelLists: [['gpt-*']],
			rateLimitPerMinute: 10,
			cacheTtlSeconds: 60,
			tokenBudget: { dailyBudgetUsd: 1, monthlyBudgetUsd: 0 },
			environmentBudget: { dailyBudgetUsd: 0, monthlyBudgetUsd: 0 },
			projectBudget: { dailyBudgetUsd: 0, monthlyBudgetUsd: 50 },
			teamBudget: { dailyBudgetUsd: 0, monthlyBudgetUsd: 0 },
			instanceBudget: { dailyBudgetUsd: 0, monthlyBudgetUsd: 0 }
		});
	});
});
