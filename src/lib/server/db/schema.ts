import {
	boolean,
	check,
	index,
	integer,
	numeric,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { user } from './auth.schema';

/*
 * Ownership: the console writes configuration and deletes old request_log rows,
 * the Go gateway writes request_log, spend_counter, rate_limit_window, response_cache, provider_file
 * and token.last_used_at. The gateway reads this schema with plain SQL
 * (gateway/internal/postgres), so a renamed column must change there too.
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
	timestamp('updated_at', { withTimezone: true })
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull();
const usd = (name: string) => numeric(name, { precision: 18, scale: 9 });

/**
 * The limits every level (organization, team, project, token) can set. NULL
 * means the level says nothing; an empty allowlist allows nothing. The cascade
 * that combines the levels lives in the gateway only (internal/limits).
 */
const limitColumns = () => ({
	allowedConnections: uuid('allowed_connections').array(),
	/** model names; a trailing "*" matches a prefix */
	allowedModels: text('allowed_models').array(),
	dailyBudgetUsd: usd('daily_budget_usd'),
	monthlyBudgetUsd: usd('monthly_budget_usd'),
	requestsPerMinute: integer('requests_per_minute'),
	/** 0 switches the response cache off */
	cacheTtlSeconds: integer('cache_ttl_seconds')
});

const limitChecks = (table: string) => [
	check(
		`${table}_limits_check`,
		sql.raw(
			'(daily_budget_usd is null or daily_budget_usd > 0) and (monthly_budget_usd is null or monthly_budget_usd > 0) and (requests_per_minute is null or requests_per_minute > 0) and (cache_ttl_seconds is null or cache_ttl_seconds >= 0)'
		)
	)
];

/** Groups projects. The first start creates one named "Default". */
export const team = pgTable(
	'team',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull(),
		slug: text('slug').notNull(),
		...limitColumns(),
		createdAt: createdAt(),
		/** soft delete, so request_log keeps resolving the name */
		deletedAt: timestamp('deleted_at', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('team_slug_uidx')
			.on(t.slug)
			.where(sql`${t.deletedAt} is null`),
		...limitChecks('team')
	]
);

/** An app, agent or workload. Owns tokens. */
export const project = pgTable(
	'project',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		teamId: uuid('team_id')
			.notNull()
			.references(() => team.id, { onDelete: 'restrict' }),
		name: text('name').notNull(),
		slug: text('slug').notNull(),
		description: text('description'),
		...limitColumns(),
		createdAt: createdAt(),
		deletedAt: timestamp('deleted_at', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('project_team_slug_uidx')
			.on(t.teamId, t.slug)
			.where(sql`${t.deletedAt} is null`),
		...limitChecks('project')
	]
);

/** A machine credential. Only its sha256 hash is needed to authenticate. */
export const token = pgTable(
	'token',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		projectId: uuid('project_id')
			.notNull()
			.references(() => project.id, { onDelete: 'restrict' }),
		name: text('name').notNull(),
		/** a label such as "production"; it carries no limits of its own */
		environment: text('environment').notNull().default('production'),
		/** masked form for the UI, e.g. "uprox_live_a1b2c3…wxyz" */
		display: text('display').notNull(),
		hashedToken: text('hashed_token').notNull().unique(),
		/** AES-256-GCM copy, only for tokens issued as re-copyable */
		encryptedToken: text('encrypted_token'),
		/** see domain.Endpoint in the gateway; empty = every endpoint */
		endpoints: text('endpoints')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		...limitColumns(),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		createdByUserId: uuid('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [index('token_project_idx').on(t.projectId), ...limitChecks('token')]
);

/** One upstream account. Several may exist per provider. */
export const providerConnection = pgTable(
	'provider_connection',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** addressable in model names: "azure-eu/gpt-6.2-sol" */
		slug: text('slug').notNull().unique(),
		provider: text('provider').notNull(),
		label: text('label').notNull(),
		baseUrl: text('base_url'),
		/** highest wins when several connections serve a model */
		priority: integer('priority').notNull().default(0),
		/** a custom endpoint that implements /responses itself */
		nativeResponses: boolean('native_responses').notNull().default(false),
		/** AES-256-GCM: iv.authTag.ciphertext, each base64 */
		encryptedKey: text('encrypted_key').notNull(),
		/** last characters of the key, for display */
		keyHint: text('key_hint'),
		createdByUserId: uuid('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [check('provider_connection_slug_check', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{0,62}$'`)]
);

/** A client-facing model name with ordered fallback targets. */
export const modelAlias = pgTable(
	'model_alias',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull().unique(),
		/** "model" or "connection-slug/model", tried in order */
		targets: text('targets').array().notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [check('model_alias_targets_check', sql`cardinality(${t.targets}) > 0`)]
);

/** A named set of permissions; see #lib/permissions for the catalogue. */
export const role = pgTable('role', {
	id: uuid('id').primaryKey().defaultRandom(),
	/** stable identifier: owner, admin, developer, viewer */
	key: text('key').notNull().unique(),
	name: text('name').notNull(),
	description: text('description'),
	permissions: text('permissions').array().notNull(),
	/** built-in roles are written by the seed and read-only in the UI */
	builtIn: boolean('built_in').notNull().default(false),
	createdAt: createdAt()
});

/** Exactly the columns that match the scope type may be set. */
const scopeCheck = (table: string) =>
	check(
		`${table}_scope_check`,
		sql.raw(
			"(scope_type = 'organization' and team_id is null and project_id is null) or (scope_type = 'team' and team_id is not null and project_id is null) or (scope_type = 'project' and team_id is null and project_id is not null)"
		)
	);

/** Gives a user a role on a scope and everything below it. */
export const roleBinding = pgTable(
	'role_binding',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		roleId: uuid('role_id')
			.notNull()
			.references(() => role.id, { onDelete: 'restrict' }),
		scopeType: text('scope_type').notNull(),
		teamId: uuid('team_id').references(() => team.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').references(() => project.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [
		scopeCheck('role_binding'),
		// one role per user and scope: changing a role updates the row
		uniqueIndex('role_binding_scope_uidx').on(
			t.userId,
			t.scopeType,
			sql`coalesce(${t.teamId}, ${t.projectId}, '00000000-0000-0000-0000-000000000000'::uuid)`
		)
	]
);

/** A pending invitation. The id is the secret in the /invite/[id] link. */
export const invitation = pgTable(
	'invitation',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		email: text('email').notNull(),
		roleId: uuid('role_id')
			.notNull()
			.references(() => role.id, { onDelete: 'restrict' }),
		scopeType: text('scope_type').notNull(),
		teamId: uuid('team_id').references(() => team.id, { onDelete: 'cascade' }),
		projectId: uuid('project_id').references(() => project.id, { onDelete: 'cascade' }),
		/** "pending" | "accepted" | "canceled" */
		status: text('status').default('pending').notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: createdAt(),
		inviterId: uuid('inviter_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' })
	},
	(t) => [index('invitation_email_idx').on(t.email), scopeCheck('invitation')]
);

/** Exact-match response cache, shared by all tokens. Written by the gateway. */
export const responseCache = pgTable(
	'response_cache',
	{
		cacheKey: text('cache_key').primaryKey(),
		statusCode: integer('status_code').notNull(),
		contentType: text('content_type').notNull(),
		response: text('response').notNull(),
		costUsd: usd('cost_usd'),
		inputTokens: integer('input_tokens'),
		outputTokens: integer('output_tokens'),
		createdAt: createdAt(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(t) => [index('response_cache_expires_idx').on(t.expiresAt)]
);

/** Organization-wide limits and switches: a single row with id 1. */
export const settings = pgTable(
	'settings',
	{
		id: integer('id').primaryKey().default(1),
		...limitColumns(),
		/** default of the "allow re-copying" switch on new tokens */
		tokensRecopyableDefault: boolean('tokens_recopyable_default').notNull().default(false),
		budgetAlertsEnabled: boolean('budget_alerts_enabled').notNull().default(false),
		budgetAlertThresholdPct: integer('budget_alert_threshold_pct').notNull().default(80),
		/** an extra recipient besides the organization's owners and admins */
		budgetAlertEmail: text('budget_alert_email'),
		/** off: SSO sign-in no longer creates unknown users */
		ssoSignupEnabled: boolean('sso_signup_enabled').notNull().default(true),
		/** NULL keeps every request; otherwise older rows are deleted, see log-retention.ts */
		requestLogRetentionDays: integer('request_log_retention_days'),
		updatedAt: updatedAt()
	},
	(t) => [
		check('settings_singleton_check', sql`${t.id} = 1`),
		check(
			'settings_retention_check',
			sql`${t.requestLogRetentionDays} is null or ${t.requestLogRetentionDays} between 1 and 3650`
		),
		...limitChecks('settings')
	]
);

/** The highest alert already mailed per budget and window, so none repeats. */
export const budgetAlertState = pgTable(
	'budget_alert_state',
	{
		scopeType: text('scope_type').notNull(),
		scopeId: text('scope_id').notNull(),
		window: text('budget_window').notNull(),
		windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
		/** "warn" | "over" */
		lastLevel: text('last_level').notNull(),
		sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.scopeType, t.scopeId, t.window] })]
);

/** Requests per token and minute, shared by every gateway replica. */
export const rateLimitWindow = pgTable(
	'rate_limit_window',
	{
		tokenId: uuid('token_id')
			.notNull()
			.references(() => token.id, { onDelete: 'cascade' }),
		windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
		count: integer('count').notNull()
	},
	(t) => [primaryKey({ columns: [t.tokenId, t.windowStart] })]
);

/** Recorded spend per budget pool and window, kept by the gateway. */
export const spendCounter = pgTable(
	'spend_counter',
	{
		/** "organization" | "team" | "project" | "token" */
		scopeType: text('scope_type').notNull(),
		/** the row's uuid, or the literal "organization" */
		scopeId: text('scope_id').notNull(),
		/** "day" | "month", UTC */
		window: text('budget_window').notNull(),
		windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
		spentUsd: usd('spent_usd').notNull()
	},
	(t) => [primaryKey({ columns: [t.scopeType, t.scopeId, t.window, t.windowStart] })]
);

/**
 * Token prices in USD per million tokens. Default rows mirror the built-in or
 * LiteLLM list; a custom row overrides the default of the same model.
 */
export const modelPrice = pgTable(
	'model_price',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		isDefault: boolean('is_default').notNull().default(true),
		/** lower-case model name, matched as the longest prefix */
		model: text('model').notNull(),
		provider: text('provider'),
		inputPerMtok: numeric('input_per_mtok', { precision: 12, scale: 4 }).notNull(),
		outputPerMtok: numeric('output_per_mtok', { precision: 12, scale: 4 }).notNull(),
		/** NULL falls back to 0.1x (read) and 1.25x (write) of the input price */
		cacheReadPerMtok: numeric('cache_read_per_mtok', { precision: 12, scale: 4 }),
		cacheWritePerMtok: numeric('cache_write_per_mtok', { precision: 12, scale: 4 }),
		/** NULL: the model has a single rate card */
		longInputPerMtok: numeric('long_input_per_mtok', { precision: 12, scale: 4 }),
		longOutputPerMtok: numeric('long_output_per_mtok', { precision: 12, scale: 4 }),
		longCacheReadPerMtok: numeric('long_cache_read_per_mtok', { precision: 12, scale: 4 }),
		longCacheWritePerMtok: numeric('long_cache_write_per_mtok', { precision: 12, scale: 4 }),
		/** inclusive prompt size of the long card; NULL = 272,000 */
		longMinPromptTokens: integer('long_min_prompt_tokens'),
		/** the largest answer the model gives; the gateway needs it for Anthropic */
		maxOutputTokens: integer('max_output_tokens'),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		uniqueIndex('model_price_default_uidx')
			.on(t.model)
			.where(sql`${t.isDefault} = true`),
		uniqueIndex('model_price_custom_uidx')
			.on(t.model)
			.where(sql`${t.isDefault} = false`)
	]
);

/**
 * Which project uploaded a file. Every project behind a connection shares one
 * provider account, so the gateway needs this to keep their files apart.
 */
export const providerFile = pgTable(
	'provider_file',
	{
		connectionId: uuid('connection_id')
			.notNull()
			.references(() => providerConnection.id, { onDelete: 'cascade' }),
		/** the provider's id, e.g. "file-abc" */
		fileId: text('file_id').notNull(),
		projectId: uuid('project_id')
			.notNull()
			.references(() => project.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ columns: [t.connectionId, t.fileId] }),
		index('provider_file_project_idx').on(t.projectId)
	]
);

/**
 * One row per gateway request. The ids carry no foreign keys: rows are written
 * in batches and must not fail because a token vanished meanwhile.
 */
export const requestLog = pgTable(
	'request_log',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** value of the x-uprox-request-id header */
		requestId: text('request_id').notNull(),
		createdAt: createdAt(),
		/** capability, e.g. "generate" */
		endpoint: text('endpoint').notNull(),
		/** the route pattern called, e.g. "/v1/responses" */
		route: text('route').notNull(),
		teamId: uuid('team_id').notNull(),
		projectId: uuid('project_id').notNull(),
		tokenId: uuid('token_id').notNull(),
		environment: text('environment').notNull(),
		provider: text('provider'),
		connectionId: uuid('connection_id'),
		/** as the client wrote it: an alias or a qualified name */
		requestedModel: text('requested_model'),
		/** as sent to the provider and priced */
		model: text('model'),
		/** "ok" | "deny" | "error" */
		status: text('status').notNull(),
		statusCode: integer('status_code').notNull(),
		costUsd: usd('cost_usd'),
		/** what a cache hit would have cost */
		savedUsd: usd('saved_usd'),
		/** includes the cache tokens */
		inputTokens: integer('input_tokens'),
		outputTokens: integer('output_tokens'),
		cacheReadTokens: integer('cache_read_tokens'),
		cacheWriteTokens: integer('cache_write_tokens'),
		savedInputTokens: integer('saved_input_tokens'),
		savedOutputTokens: integer('saved_output_tokens'),
		/** "standard" | "long"; NULL when nothing was priced */
		contextTier: text('context_tier'),
		latencyMs: integer('latency_ms').notNull(),
		firstByteMs: integer('first_byte_ms'),
		streamed: boolean('streamed').notNull().default(false),
		/** true when the request changed wire format on the way */
		translated: boolean('translated').notNull().default(false),
		ip: text('ip'),
		detail: text('detail')
	},
	(t) => [
		index('request_log_created_idx').on(t.createdAt),
		index('request_log_team_created_idx').on(t.teamId, t.createdAt),
		index('request_log_project_created_idx').on(t.projectId, t.createdAt),
		index('request_log_token_created_idx').on(t.tokenId, t.createdAt),
		// usage without a price: the backlog the prices page offers to backfill
		index('request_log_unpriced_idx')
			.on(t.model)
			.where(sql`${t.costUsd} is null and ${t.inputTokens} is not null`)
	]
);

/** Who changed what in the console. Append-only. */
export const auditLog = pgTable(
	'audit_log',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		createdAt: createdAt(),
		actorUserId: uuid('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		/** kept as text, so the entry survives the user */
		actorEmail: text('actor_email'),
		/** e.g. "token.create", "connection.update" */
		action: text('action').notNull(),
		targetType: text('target_type').notNull(),
		targetId: text('target_id'),
		targetName: text('target_name'),
		teamId: uuid('team_id'),
		projectId: uuid('project_id'),
		detail: text('detail'),
		ip: text('ip')
	},
	(t) => [index('audit_log_created_idx').on(t.createdAt)]
);

export * from './auth.schema';
