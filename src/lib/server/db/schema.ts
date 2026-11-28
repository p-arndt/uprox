import {
	pgTable,
	text,
	uuid,
	timestamp,
	integer,
	numeric,
	boolean,
	uniqueIndex,
	index,
	primaryKey,
	check
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';
import { user } from './auth.schema';
import { team, teamMember } from './team.schema';

export * from './team.schema';

/**
 * A machine identity: an app, workload, or agent that authenticates to the
 * gateway with machine tokens. The whole instance is a single workspace, so
 * projects are not scoped to any organization.
 */
export const project = pgTable(
	'project',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull(),
		// free-form classification e.g. "agent", "workload", "app"
		type: text('type').notNull().default('app'),
		description: text('description'),
		// The team that owns the project. Nullable only for sandboxes; every other
		// project belongs to exactly one team (see the check constraint below).
		teamId: uuid('team_id').references(() => team.id, { onDelete: 'restrict' }),
		// The user a sandbox belongs to. Set exactly when type is 'sandbox'.
		ownerUserId: uuid('owner_user_id').references(() => user.id, { onDelete: 'cascade' }),
		// ---- inline limits & access (NULL = inherit the team / instance default) ----
		// Each is merged independently; see effective-config.ts for the exact cascade.
		// Empty (non-null) allowlist still means "allow all".
		allowedProviders: text('allowed_providers').array(),
		allowedModels: text('allowed_models').array(),
		preferredProvider: text('preferred_provider'),
		// requests/min; NULL = inherit, 0 = explicitly unlimited
		rateLimitPerMinute: integer('rate_limit_per_minute'),
		// USD spend ceilings summed across ALL of this project's tokens (the aggregate
		// ceiling). NULL = inherit, 0 = unlimited. Enforced alongside per-token budgets.
		dailyBudgetUsd: numeric('daily_budget_usd', { precision: 12, scale: 4 }),
		monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 12, scale: 4 }),
		// NULL = inherit, 0 = off, >0 = TTL seconds
		cacheTtlSeconds: integer('cache_ttl_seconds'),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		// Soft delete: projects are retired, not removed, so historical audit-log
		// and usage rows keep resolving the project name (a hard delete would null
		// out auditLog.projectId and surface "Deleted project"). A retired project
		// is hidden from listings and its tokens are revoked; see deleteProject.
		deletedAt: timestamp('deleted_at')
	},
	(t) => [
		// one live sandbox per user; a retired one does not count
		uniqueIndex('project_sandbox_owner_uidx')
			.on(t.ownerUserId)
			.where(sql`${t.type} = 'sandbox' and ${t.deletedAt} is null`),
		// a sandbox has an owner and no team; every other project has a team and no owner
		check(
			'project_ownership_check',
			sql`(${t.type} = 'sandbox' and ${t.ownerUserId} is not null and ${t.teamId} is null)
			or (${t.type} <> 'sandbox' and ${t.ownerUserId} is null and ${t.teamId} is not null)`
		)
	]
);

/**
 * A deployment stage of a project (production, staging, dev, …). Tokens belong to
 * one environment, and the environment carries its own limit layer and budget
 * pool between the project and the token. The upstream provider key a project
 * pins now lives here, so staging can use a different Azure resource than
 * production.
 */
export const environment = pgTable(
	'environment',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		projectId: uuid('project_id')
			.notNull()
			.references(() => project.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		// lowercase [a-z0-9-], unique per project among live environments
		slug: text('slug').notNull(),
		// the project's fallback environment (production); tokens default to it
		isDefault: boolean('is_default').notNull().default(false),
		// ---- inline limits & access (NULL = inherit), same fields as the project ----
		allowedProviders: text('allowed_providers').array(),
		allowedModels: text('allowed_models').array(),
		preferredProvider: text('preferred_provider'),
		// requests/min; NULL = inherit, 0 = explicitly unlimited
		rateLimitPerMinute: integer('rate_limit_per_minute'),
		// USD ceilings summed across every token of this environment
		dailyBudgetUsd: numeric('daily_budget_usd', { precision: 12, scale: 4 }),
		monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 12, scale: 4 }),
		// NULL = inherit, 0 = off, >0 = TTL seconds
		cacheTtlSeconds: integer('cache_ttl_seconds'),
		// Pinned upstream credential for this environment. NULL = the provider's
		// default secret. The FK nulls out automatically if the secret is removed.
		providerSecretId: uuid('provider_secret_id').references(() => providerSecret.id, {
			onDelete: 'set null'
		}),
		// reserved for the Requests drawer; not read by the gateway yet
		logBodies: boolean('log_bodies').notNull().default(false),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		// soft delete, like projects, so historical audit rows keep their name
		deletedAt: timestamp('deleted_at')
	},
	(t) => [
		uniqueIndex('environment_project_slug_uidx')
			.on(t.projectId, t.slug)
			.where(sql`${t.deletedAt} is null`),
		uniqueIndex('environment_project_default_uidx')
			.on(t.projectId)
			.where(sql`${t.isDefault} = true`)
	]
);

/**
 * Opaque machine token. We NEVER store the raw token — only its sha256 hash,
 * exactly like a password. The plaintext is shown to the user exactly once.
 */
export const machineToken = pgTable(
	'machine_token',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		projectId: uuid('project_id')
			.notNull()
			.references(() => project.id, { onDelete: 'cascade' }),
		// the environment this token belongs to. projectId is kept in sync with
		// environment.projectId (denormalized) so project-level sums stay one index.
		environmentId: uuid('environment_id')
			.notNull()
			.references(() => environment.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		// non-secret prefix kept for display, e.g. "uprox_live_a1b2…"
		display: text('display').notNull(),
		hashedToken: text('hashed_token').notNull().unique(),
		// Optional reversible copy of the raw token, AES-256-GCM encrypted (same
		// `iv.authTag.ciphertext` payload as provider secrets). Populated ONLY when
		// the token was issued as re-copyable, so operators can reveal the secret
		// again later instead of reissuing. NULL = secure default, the plaintext is
		// recoverable from nowhere (hash only). Trades the can't-leak guarantee for
		// convenience: DB + ENCRYPTION_KEY together expose these. Never used for
		// auth — resolveToken always matches on hashedToken.
		encryptedToken: text('encrypted_token'),
		// per-token scopes, e.g. ["chat", "models", "embeddings"]
		scopes: text('scopes')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		// Per-token model allowlist. NARROWS the effective access — a model must
		// satisfy every non-empty allowlist across all layers to be reachable
		// (intersection; a layer can only restrict, never widen). Empty = no
		// restriction from this layer. Trailing "*" is a prefix glob.
		allowedModels: text('allowed_models')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		// ---- inline limits & access (NULL = inherit) ----
		// Highest-priority layer in the effective-config cascade: a value set here
		// overrides the environment, the project and the team. See effective-config.ts.
		allowedProviders: text('allowed_providers').array(),
		preferredProvider: text('preferred_provider'),
		// requests/min; NULL = inherit, 0 = unlimited
		rateLimitPerMinute: integer('rate_limit_per_minute'),
		// Per-token USD spend ceilings (this token's personal cap). NULL = inherit,
		// 0 = unlimited. Enforced in ADDITION to the project's aggregate budget.
		dailyBudgetUsd: numeric('daily_budget_usd', { precision: 12, scale: 4 }),
		monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 12, scale: 4 }),
		// NULL = inherit, 0 = off, >0 = TTL seconds
		cacheTtlSeconds: integer('cache_ttl_seconds'),
		lastUsedAt: timestamp('last_used_at'),
		expiresAt: timestamp('expires_at'),
		revokedAt: timestamp('revoked_at'),
		createdByUserId: uuid('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [
		index('machine_token_project_idx').on(t.projectId),
		index('machine_token_environment_idx').on(t.environmentId)
	]
);

/**
 * Upstream provider API key (OpenAI, Anthropic, …), encrypted at rest with
 * AES-256-GCM. A provider may have several secrets — e.g. multiple Azure OpenAI
 * resources, each its own endpoint + key. A project can pin one of them via
 * `project.providerSecretId`; otherwise the gateway uses the provider's
 * highest-`priority` secret (see selectProviderSecret / loadProviderCreds).
 */
export const providerSecret = pgTable(
	'provider_secret',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		// "openai" | "anthropic" | "azure" | …
		provider: text('provider').notNull(),
		// human-readable name to tell several secrets of one provider apart
		// (e.g. "Azure East US", "Azure Sweden"). Shown in the project picker.
		label: text('label'),
		// Upstream endpoint override. Required for providers whose base URL is
		// deployment-specific (Azure OpenAI's resource endpoint); NULL otherwise,
		// in which case the provider's static baseUrl is used.
		baseUrl: text('base_url'),
		// Default-selection priority among several secrets of the SAME provider.
		// When a project hasn't pinned a specific secret, the highest-priority one
		// for the resolved provider is used (oldest breaks ties). Default 0. See
		// selectProviderSecret. (Routing *between* providers for a shared model
		// namespace — OpenAI vs Azure — is the preferredProvider limit, not this.)
		priority: integer('priority').notNull().default(0),
		// AES-256-GCM payload: iv:authTag:ciphertext (all base64)
		encryptedSecret: text('encrypted_secret').notNull(),
		// last 4 chars of the raw key, for display only
		hint: text('hint'),
		createdByUserId: uuid('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	// Non-unique: a provider may hold several secrets (e.g. many Azure resources).
	// The index keeps the by-provider lookup in loadProviderCreds fast.
	(t) => [index('provider_secret_provider_idx').on(t.provider)]
);

/**
 * A reusable set of limit values. Nothing links to a template: a form copies its
 * values into the inline fields, and later edits to the template change nothing.
 */
export const template = pgTable('template', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	// empty array means "all allowed"
	allowedProviders: text('allowed_providers')
		.array()
		.notNull()
		.default(sql`'{}'::text[]`),
	allowedModels: text('allowed_models')
		.array()
		.notNull()
		.default(sql`'{}'::text[]`),
	// When OpenAI and Azure both serve a shared model namespace, this provider
	// id is copied in as the preferred backend. NULL = fall back to priority/order.
	preferredProvider: text('preferred_provider'),
	// requests per minute, 0 = unlimited
	rateLimitPerMinute: integer('rate_limit_per_minute').notNull().default(0),
	// spend ceilings in USD over a rolling window, summed per project. 0 = unlimited.
	dailyBudgetUsd: numeric('daily_budget_usd', { precision: 12, scale: 4 }).notNull().default('0'),
	monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 12, scale: 4 })
		.notNull()
		.default('0'),
	// exact-match cache TTL override, in seconds. NULL = inherit the instance
	// default; 0 = explicitly disabled; >0 = override the instance default.
	cacheTtlSeconds: integer('cache_ttl_seconds'),
	createdAt: timestamp('created_at').defaultNow().notNull()
});

/**
 * Exact-match response cache. Keyed by a hash of (provider, path, normalized
 * request body) and shared instance-wide, so identical requests from any
 * project hit the same entry. Only successful, non-streaming responses are
 * cached, and only when the request's effective cacheTtlSeconds is above zero.
 */
export const responseCache = pgTable(
	'response_cache',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		// sha256 of provider + path + canonical-JSON body
		cacheKey: text('cache_key').notNull(),
		provider: text('provider').notNull(),
		model: text('model'),
		statusCode: integer('status_code').notNull(),
		// the verbatim upstream JSON body to replay
		response: text('response').notNull(),
		// the cost the original (miss) response was billed at — replayed as the
		// exact amount saved on each subsequent hit
		costUsd: numeric('cost_usd', { precision: 12, scale: 6 }),
		// LLM tokens the original (miss) request consumed, replayed on each hit
		// as `savedInputTokens` / `savedOutputTokens` in the audit log so the
		// analytics can report how many tokens uprox's cache saved upstream.
		inputTokens: integer('input_tokens'),
		outputTokens: integer('output_tokens'),
		hits: integer('hits').notNull().default(0),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		expiresAt: timestamp('expires_at').notNull()
	},
	(t) => [
		uniqueIndex('response_cache_key_uidx').on(t.cacheKey),
		index('response_cache_expires_idx').on(t.expiresAt)
	]
);

/**
 * Instance-wide gateway settings — a single row (id = 1). Holds optimization
 * knobs that aren't access control (the default response-cache TTL, applied to
 * every project unless a project or token overrides it) and budget-alert
 * configuration.
 */
export const settings = pgTable('settings', {
	// fixed singleton id; there is only ever one settings row
	id: integer('id').primaryKey().default(1),
	// default exact-match cache TTL in seconds for the whole instance. 0 = off.
	cacheTtlSeconds: integer('cache_ttl_seconds').notNull().default(0),
	// default for the "allow re-copying" checkbox when issuing a new token. When on,
	// new tokens are stored re-copyable (encrypted at rest) unless the issuer opts
	// out per token; when off, new tokens are hash-only unless the issuer opts in.
	// Off by default — the secure hash-only behaviour stays the default. Only the
	// default; never forces existing or individual tokens. See machineToken.encryptedToken.
	tokensRecopyableDefault: boolean('tokens_recopyable_default').notNull().default(false),
	// Instance-wide spend ceilings, summed across EVERY project and token. The
	// top, broadest layer of budget enforcement (above the per-project aggregate
	// and per-token caps) — a request must stay within all that apply. NULL or 0
	// = unlimited. UTC daily/monthly windows, summed from the audit log like the
	// other budgets. See budget.ts ('instance' scope) and effective-config.ts.
	dailyBudgetUsd: numeric('daily_budget_usd', { precision: 12, scale: 4 }),
	monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 12, scale: 4 }),
	// budget alerts: when on, a project crossing the warn threshold (or its
	// ceiling) emails the instance's owners/admins (plus budgetAlertEmail if set).
	// Opt-in because it sends mail; threshold is a percentage of the ceiling.
	budgetAlertsEnabled: boolean('budget_alerts_enabled').notNull().default(false),
	budgetAlertThresholdPct: integer('budget_alert_threshold_pct').notNull().default(80),
	// optional extra recipient (e.g. a team distribution list)
	budgetAlertEmail: text('budget_alert_email'),
	// when off, SSO sign-in no longer auto-provisions unknown users: only existing
	// members, invited addresses and the very first (bootstrap) account get in.
	// On by default, matching the original auto-provisioning behaviour.
	ssoSignupEnabled: boolean('sso_signup_enabled').notNull().default(true),
	// Personal sandboxes: created on first use, one per user. Disabling them keeps
	// the rows; the gateway rejects their tokens until they are turned back on.
	sandboxEnabled: boolean('sandbox_enabled').notNull().default(true),
	// monthly USD ceiling copied onto each sandbox project when it is created (0 = unlimited)
	sandboxMonthlyBudgetUsd: numeric('sandbox_monthly_budget_usd', { precision: 12, scale: 4 })
		.notNull()
		.default('10'),
	// how long a token issued in a sandbox lives by default, and at most
	sandboxTokenTtlDays: integer('sandbox_token_ttl_days').notNull().default(7),
	updatedAt: timestamp('updated_at')
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull()
});

/**
 * Per-token request counters for the gateway rate limiter (ratelimit.ts): one
 * row per (token, minute window), shared by every replica. Rows older than a
 * couple of minutes are swept by ratelimit.ts.
 */
export const rateLimitWindow = pgTable(
	'rate_limit_window',
	{
		tokenId: uuid('token_id')
			.notNull()
			.references(() => machineToken.id, { onDelete: 'cascade' }),
		// date_trunc('minute', now()) in DB time, so replicas agree on the window
		windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
		count: integer('count').notNull()
	},
	(t) => [primaryKey({ columns: [t.tokenId, t.windowStart] })]
);

/**
 * Per-model token pricing used to estimate request cost for spend tracking and
 * budgets. Prices are in USD per 1,000,000 tokens.
 *
 * Two scopes share this table, distinguished by `isDefault`:
 *  - true  → platform defaults, seeded once from the built-in price list. Used
 *            for any model the instance hasn't given its own price.
 *  - false → an instance-specific price: either an override of a default model
 *            or an entirely new model the defaults don't cover.
 *
 * Cost lookup prefers a custom row and falls back to the matching default row,
 * so deleting a custom row simply reverts that model to the platform default.
 */
export const modelPrice = pgTable(
	'model_price',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		// true = platform default; false = instance-specific override/addition.
		isDefault: boolean('is_default').notNull().default(true),
		// model name or longest-prefix key, matched like the legacy static map
		// (e.g. "gpt-4o", "claude-opus-4-7"). Lower-cased on write.
		model: text('model').notNull(),
		// provider id ("openai" | "anthropic" | "azure"), for display/grouping
		provider: text('provider'),
		// USD per 1,000,000 tokens
		inputPerMtok: numeric('input_per_mtok', { precision: 12, scale: 4 }).notNull(),
		outputPerMtok: numeric('output_per_mtok', { precision: 12, scale: 4 }).notNull(),
		// USD per 1,000,000 tokens for provider prompt-cache traffic, distinct from
		// the full input price. Both nullable: a NULL falls back to a multiplier of
		// the input price in the cost calc (read 0.1×, write 1.25×), so custom rows
		// without explicit cache prices still price caching sensibly. Only Anthropic
		// and OpenAI's GPT-5.6 family and later *surcharge* cache writes (1.25×);
		// elsewhere a written token is billed as plain input, which those default
		// rows encode by setting cache_write_per_mtok = input_per_mtok.
		cacheReadPerMtok: numeric('cache_read_per_mtok', { precision: 12, scale: 4 }),
		cacheWritePerMtok: numeric('cache_write_per_mtok', { precision: 12, scale: 4 }),
		// Long-context rate card, billed once a request's prompt reaches
		// LONG_CONTEXT_MIN_PROMPT_TOKENS (see providers.ts). All nullable:
		// long_input_per_mtok being NULL means the model has a single rate card and
		// every request bills at the standard columns above.
		longInputPerMtok: numeric('long_input_per_mtok', { precision: 12, scale: 4 }),
		longOutputPerMtok: numeric('long_output_per_mtok', { precision: 12, scale: 4 }),
		longCacheReadPerMtok: numeric('long_cache_read_per_mtok', { precision: 12, scale: 4 }),
		longCacheWritePerMtok: numeric('long_cache_write_per_mtok', { precision: 12, scale: 4 }),
		// Inclusive prompt size (tokens) at which the long card applies. NULL uses
		// LONG_CONTEXT_MIN_PROMPT_TOKENS (OpenAI's 272k); Haiku 5.5, say, flips
		// above 100k. Ignored while long_input_per_mtok is NULL.
		longMinPromptTokens: integer('long_min_prompt_tokens'),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(t) => [
		// one default per model, and one custom override per model. Split into two
		// partial indexes so a default and an override can coexist for one model.
		uniqueIndex('model_price_default_uidx')
			.on(t.model)
			.where(sql`${t.isDefault} = true`),
		uniqueIndex('model_price_custom_uidx')
			.on(t.model)
			.where(sql`${t.isDefault} = false`)
	]
);

/**
 * Append-only audit trail of every gateway request and admin action.
 */
export const auditLog = pgTable(
	'audit_log',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		projectId: uuid('project_id').references(() => project.id, { onDelete: 'set null' }),
		// the environment the request or change belongs to; set on write
		environmentId: uuid('environment_id').references(() => environment.id, {
			onDelete: 'set null'
		}),
		// the team that owned the project when the row was written; keeps history
		// correct if the project later moves. NULL for org-level admin actions.
		teamId: uuid('team_id').references(() => team.id, { onDelete: 'set null' }),
		tokenId: uuid('token_id').references(() => machineToken.id, { onDelete: 'set null' }),
		// "gateway.chat", "gateway.models", "token.create", … (rows before 2026-09 also used "policy.deny" for gateway denials)
		action: text('action').notNull(),
		provider: text('provider'),
		model: text('model'),
		// "allow" | "deny" | "error" | "ok"
		status: text('status').notNull(),
		statusCode: integer('status_code'),
		costUsd: numeric('cost_usd', { precision: 12, scale: 6 }),
		// for cache hits: the exact amount saved (the cached entry's original cost)
		savedUsd: numeric('saved_usd', { precision: 12, scale: 6 }),
		// LLM tokens consumed by this request, as reported by the upstream provider.
		// NULL when the response carried no usage block (e.g. cache hits, errors,
		// non-JSON responses, or models that do not report token counts).
		inputTokens: integer('input_tokens'),
		outputTokens: integer('output_tokens'),
		// for cache hits: tokens the original (miss) request would have consumed,
		// replayed here so the analytics can show "tokens saved by cache" without
		// inflating the actual-consumption columns above.
		savedInputTokens: integer('saved_input_tokens'),
		savedOutputTokens: integer('saved_output_tokens'),
		// input tokens the *upstream provider* served from its own prompt cache
		// (OpenAI/Anthropic prompt caching) — distinct from uprox's exact-match
		// response cache. This is the cache *read* count. NULL when the response
		// reported no cache usage.
		providerCachedTokens: integer('provider_cached_tokens'),
		// input tokens written to the upstream provider's prompt cache this request
		// (Anthropic `cache_creation_input_tokens`, OpenAI GPT-5.6+
		// `prompt_tokens_details.cache_write_tokens`). Billed at a premium over
		// normal input. NULL when the response reported no cache-write usage —
		// which is every OpenAI model below GPT-5.6, none of which surcharge writes.
		cacheWriteTokens: integer('cache_write_tokens'),
		// which rate card this request billed against: "standard" | "long". A model
		// with a long-context card (model_price.long_input_per_mtok) bills its whole
		// request at 2×/1.5× once the prompt reaches LONG_CONTEXT_MIN_PROMPT_TOKENS,
		// so the same token count can cost twice as much depending on this. NULL
		// when nothing was priced (a denial, an error, an unpriced model).
		contextTier: text('context_tier'),
		latencyMs: integer('latency_ms'),
		ip: text('ip'),
		detail: text('detail'),
		// the signed-in user behind an admin action; NULL for gateway traffic and
		// system work. Kept as NULL (not deleted) when the user is removed.
		actorUserId: uuid('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [
		index('audit_log_created_idx').on(t.createdAt),
		// Usage analytics only read gateway traffic inside a time window. The
		// migration adds an INCLUDE list of the aggregated columns (drizzle cannot
		// express INCLUDE) so those scans can be answered from the index alone.
		index('audit_log_gateway_created_idx')
			.on(t.createdAt)
			.where(sql`${t.action} like 'gateway.%'`),
		// budget enforcement sums spend per project / per token since a day or month start
		index('audit_log_project_created_idx').on(t.projectId, t.createdAt),
		index('audit_log_token_created_idx').on(t.tokenId, t.createdAt),
		// environment budgets sum spend per environment since a day or month start
		index('audit_log_environment_created_idx').on(t.environmentId, t.createdAt),
		// team budgets and the Requests page for members sum spend per team
		index('audit_log_team_created_idx').on(t.teamId, t.createdAt),
		// requests that reported usage but got no cost (their model had no price):
		// the backlog the Models page offers to backfill. Stays tiny once priced.
		index('audit_log_unpriced_idx')
			.on(t.model)
			.where(sql`${t.costUsd} is null and ${t.inputTokens} is not null`)
	]
);

/**
 * A notification event: something that happened and is worth telling someone
 * about (a budget crossed, a token expiring, a provider failing). Created once per
 * `dedupeKey`, so a sweep or a retried request can never announce the same thing
 * twice. Who sees it is decided by the receipts, not by the event itself.
 */
export const notificationEvent = pgTable(
	'notification_event',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		// a NOTIFICATION_KINDS id, e.g. "budget.over" or "token.expiring"
		kind: text('kind').notNull(),
		// "info" | "warn" | "danger"
		level: text('level').notNull(),
		title: text('title').notNull(),
		body: text('body'),
		// where the fix lives, relative to the app origin
		href: text('href'),
		// the scope the event is about; recipients are picked from these
		teamId: uuid('team_id').references(() => team.id, { onDelete: 'set null' }),
		projectId: uuid('project_id').references(() => project.id, { onDelete: 'set null' }),
		environmentId: uuid('environment_id').references(() => environment.id, {
			onDelete: 'set null'
		}),
		tokenId: uuid('token_id').references(() => machineToken.id, { onDelete: 'set null' }),
		// the person the event is about (a token's creator, a sandbox owner, a new member)
		subjectUserId: uuid('subject_user_id').references(() => user.id, { onDelete: 'set null' }),
		// identifies the thing and the window it happened in; the unique key is the dedupe ledger
		dedupeKey: text('dedupe_key').notNull().unique(),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [index('notification_event_created_idx').on(t.createdAt)]
);

/** One row per recipient of an event: the inbox entry and its read state. */
export const notificationReceipt = pgTable(
	'notification_receipt',
	{
		eventId: uuid('event_id')
			.notNull()
			.references(() => notificationEvent.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		readAt: timestamp('read_at'),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [
		primaryKey({ columns: [t.eventId, t.userId] }),
		index('notification_receipt_user_idx').on(t.userId, t.createdAt)
	]
);

/**
 * An outbound webhook. Email is built in and needs no row. The URL is a secret
 * (Slack and Teams URLs carry their token in the path), so it is stored encrypted;
 * `urlHost` keeps the host for display without decrypting.
 */
export const notificationChannel = pgTable('notification_channel', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	// "slack" | "teams" | "discord" | "generic"
	preset: text('preset').notNull(),
	urlHost: text('url_host').notNull(),
	encryptedUrl: text('encrypted_url').notNull(),
	enabled: boolean('enabled').notNull().default(true),
	createdAt: timestamp('created_at').defaultNow().notNull()
});

/**
 * Whether an event kind goes to a channel. `channelKey` is "email" or a
 * notification_channel id. A missing row means the kind's built-in default.
 */
export const notificationRule = pgTable(
	'notification_rule',
	{
		eventKind: text('event_kind').notNull(),
		channelKey: text('channel_key').notNull(),
		enabled: boolean('enabled').notNull(),
		updatedAt: timestamp('updated_at').defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.eventKind, t.channelKey] })]
);

export const teamRelations = relations(team, ({ many }) => ({
	members: many(teamMember),
	projects: many(project)
}));

export const teamMemberRelations = relations(teamMember, ({ one }) => ({
	team: one(team, { fields: [teamMember.teamId], references: [team.id] }),
	user: one(user, { fields: [teamMember.userId], references: [user.id] })
}));

export const projectRelations = relations(project, ({ one, many }) => ({
	team: one(team, { fields: [project.teamId], references: [team.id] }),
	environments: many(environment),
	tokens: many(machineToken)
}));

export const environmentRelations = relations(environment, ({ one, many }) => ({
	project: one(project, { fields: [environment.projectId], references: [project.id] }),
	tokens: many(machineToken)
}));

export const machineTokenRelations = relations(machineToken, ({ one }) => ({
	project: one(project, { fields: [machineToken.projectId], references: [project.id] }),
	environment: one(environment, {
		fields: [machineToken.environmentId],
		references: [environment.id]
	})
}));

export * from './auth.schema';
