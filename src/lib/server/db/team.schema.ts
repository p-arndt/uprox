import { boolean, index, integer, numeric, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.schema';

/**
 * A group of people who share projects, tokens and budgets. Each team is its own
 * budget pool and carries its own limit layer, between the org defaults and the
 * project. Team admins manage the team; the two flags widen what plain members
 * may do.
 */
export const team = pgTable('team', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	// lowercase [a-z0-9-], unique across the instance
	slug: text('slug').notNull().unique(),
	// Free-text grouping label (department, business unit, cost center) for
	// reporting only: costs can be grouped and filtered by it. Carries no rights,
	// limits or budget. NULL = no department. Set by Org admins.
	department: text('department'),
	// ---- inline limits & access (NULL = inherit the org default), same fields as a project ----
	allowedProviders: text('allowed_providers').array(),
	allowedModels: text('allowed_models').array(),
	preferredProvider: text('preferred_provider'),
	rateLimitPerMinute: integer('rate_limit_per_minute'),
	dailyBudgetUsd: numeric('daily_budget_usd', { precision: 12, scale: 4 }),
	monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 12, scale: 4 }),
	cacheTtlSeconds: integer('cache_ttl_seconds'),
	// plain members may create tokens in the team's projects (and revoke their own)
	membersCanCreateTokens: boolean('members_can_create_tokens').notNull().default(true),
	// plain members may create, edit and delete the team's projects and environments
	membersCanManageProjects: boolean('members_can_manage_projects').notNull().default(false),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	// soft delete: a retired team keeps its name for historical audit rows
	deletedAt: timestamp('deleted_at')
});

/** Who belongs to which team, and whether they administer it. */
export const teamMember = pgTable(
	'team_member',
	{
		teamId: uuid('team_id')
			.notNull()
			.references(() => team.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		// "admin" | "member"
		role: text('role').notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.teamId, t.userId] }), index('team_member_user_idx').on(t.userId)]
);
