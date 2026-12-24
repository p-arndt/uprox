/**
 * The one-time import of a uprox 0.32 database into a new, empty one. The old
 * database is only read. Users, provider keys and tokens keep working, because both
 * versions hash passwords and tokens and encrypt keys the same way.
 *
 * Left behind: sessions and cached answers. The request log follows in a step of its
 * own (see legacy-history), together with the deleted services and revoked tokens it
 * names. The spend of the current day and month moves with the configuration, so that
 * budgets do not start again at zero.
 */
import postgres from 'postgres';
import { eq, isNull } from 'drizzle-orm';
import { startOfUtcDay, startOfUtcMonth } from '#lib/features/budget/budget.ts';
import type { RoleKey } from '#lib/permissions.ts';
import type { Endpoint } from '#lib/scopes.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { decrypt } from '#lib/server/crypto.ts';
import { connectionOptions, db, type Transaction } from '#lib/server/db/index.ts';
import {
	account,
	invitation,
	modelPrice,
	project,
	providerConnection,
	role,
	roleBinding,
	settings,
	spendCounter,
	team,
	token,
	user
} from '#lib/server/db/schema.ts';
import { slugFor, slugify } from '#lib/server/input.ts';
import { importHistory, isHistoryMissing } from '#lib/server/legacy-history.ts';
import {
	convertLimits,
	convertRates,
	firstSet,
	type LegacyLayer
} from '#lib/server/legacy-limits.ts';
import { getProvider, PROVIDER_IDS } from '#lib/server/providers.ts';

/** Runs one statement on the old database. */
export type LegacyQuery = <T>(statement: string) => Promise<T[]>;

/** When the last migration of 0.32 was generated, as drizzle records it. */
const LAST_LEGACY_MIGRATION = 1795644785155;

/** An unknown scope is kept as it is: dropping the last one would open every endpoint. */
const ENDPOINT_OF_SCOPE: Record<string, Endpoint> = {
	chat: 'generate',
	responses: 'generate',
	transcriptions: 'audio',
	embeddings: 'embeddings',
	images: 'images',
	files: 'files',
	realtime: 'realtime',
	models: 'models'
};

const LIMITS =
	'allowed_providers, allowed_models, preferred_provider, rate_limit_per_minute, daily_budget_usd, monthly_budget_usd, cache_ttl_seconds';

/** 0.32 stored UTC in columns without a time zone. */
const utc = (...columns: string[]) =>
	columns.map((c) => `${c} at time zone 'UTC' as ${c}`).join(', ');

interface LegacyService extends LegacyLayer {
	id: string;
	name: string;
	description: string | null;
	policy_id: string | null;
	provider_secret_id: string | null;
	created_at: Date;
}

interface LegacyToken extends LegacyLayer {
	id: string;
	service_id: string;
	name: string;
	display: string;
	hashed_token: string;
	encrypted_token: string | null;
	scopes: string[];
	policy_id: string | null;
	last_used_at: Date | null;
	expires_at: Date | null;
	created_by_user_id: string | null;
	created_at: Date;
}

interface LegacySecret {
	id: string;
	provider: string;
	label: string | null;
	base_url: string | null;
	encrypted_secret: string;
	hint: string | null;
	created_by_user_id: string | null;
	created_at: Date;
}

interface LegacySettings {
	cache_ttl_seconds: number;
	members_can_manage_tokens: boolean;
	members_can_manage_services: boolean;
	tokens_recopyable_default: boolean;
	daily_budget_usd: string | null;
	monthly_budget_usd: string | null;
	budget_alerts_enabled: boolean;
	budget_alert_threshold_pct: number;
	budget_alert_email: string | null;
	sso_signup_enabled: boolean;
}

/** Something v1 cannot express, for the operator to look at. */
interface Note {
	projectId: string;
	name: string;
	text: string;
}

export interface ImportReport {
	users: number;
	connections: number;
	projects: number;
	tokens: number;
	notes: Note[];
}

async function requireLegacyVersion(legacy: LegacyQuery, name: string): Promise<void> {
	const fail = (why: string): never => {
		throw new Error(`IMPORT_POSTGRES_DB: "${name}" ${why}`);
	};
	const [table] = await legacy<{ found: boolean }>(
		`select to_regclass('drizzle.__drizzle_migrations') is not null as found`
	);
	if (!table?.found) return fail('is not a uprox database.');
	const [last] = await legacy<{ at: string | null }>(
		'select max(created_at)::text as at from drizzle.__drizzle_migrations'
	);
	const at = Number(last?.at ?? 0);
	if (at < LAST_LEGACY_MIGRATION) fail('is older than uprox 0.32. Update it to 0.32.0 first.');
	if (at > LAST_LEGACY_MIGRATION) fail('is not a uprox 0.32 database.');
}

async function importUsers(tx: Transaction, legacy: LegacyQuery, teamwork: LegacySettings | null) {
	const roles = await tx.select({ id: role.id, key: role.key }).from(role);
	const roleId = (legacyRole: string): string => {
		const member: RoleKey =
			teamwork?.members_can_manage_tokens || teamwork?.members_can_manage_services
				? 'developer'
				: 'viewer';
		const key = legacyRole === 'owner' || legacyRole === 'admin' ? legacyRole : member;
		return roles.find((r) => r.key === key)!.id;
	};

	const users = await legacy<typeof user.$inferSelect & { role: string }>(
		`select id, name, email, email_verified as "emailVerified", image, role,
			created_at at time zone 'UTC' as "createdAt", updated_at at time zone 'UTC' as "updatedAt"
		from "user" order by created_at`
	);
	for (const { role: legacyRole, ...row } of users) {
		await tx.insert(user).values(row);
		await tx
			.insert(roleBinding)
			.values({ userId: row.id, roleId: roleId(legacyRole), scopeType: 'organization' });
	}
	// The provider's own tokens stay behind; the next sign-in brings new ones.
	const accounts = await legacy<typeof account.$inferInsert>(
		`select id, account_id as "accountId", provider_id as "providerId", user_id as "userId", password,
			created_at at time zone 'UTC' as "createdAt", updated_at at time zone 'UTC' as "updatedAt"
		from account`
	);
	for (const row of accounts) await tx.insert(account).values(row);

	const invitations = await legacy<{
		id: string;
		email: string;
		role: string;
		inviter_id: string;
		expires_at: Date;
		created_at: Date;
	}>(
		`select id, email, role, inviter_id, ${utc('expires_at', 'created_at')} from invitation
		where status = 'pending' and expires_at > now() at time zone 'UTC'`
	);
	for (const row of invitations) {
		await tx.insert(invitation).values({
			id: row.id,
			email: row.email,
			roleId: roleId(row.role),
			scopeType: 'organization',
			inviterId: row.inviter_id,
			expiresAt: row.expires_at,
			createdAt: row.created_at
		});
	}
	return users.length;
}

/** Appends -2, -3, … until the slug is free. */
function uniqueSlug(slug: string, taken: Set<string>): string {
	let free = slug;
	for (let n = 2; taken.has(free); n++) free = `${slug.slice(0, 58)}-${n}`;
	taken.add(free);
	return free;
}

function requireSameKey(secrets: readonly LegacySecret[]): void {
	try {
		for (const { encrypted_secret } of secrets) decrypt(encrypted_secret);
	} catch {
		throw new Error(
			'IMPORT_POSTGRES_DB: the provider keys cannot be decrypted. Use the ENCRYPTION_KEY of the old installation.'
		);
	}
}

/**
 * 0.32 picked the provider first (the preferred one, then a fixed order) and then its
 * best secret. v1 compares all connections by priority, so the order becomes numbers.
 */
async function importConnections(
	tx: Transaction,
	legacy: LegacyQuery,
	preferred: string | null
): Promise<LegacySecret[]> {
	const secrets = await legacy<LegacySecret>(
		`select id, provider, label, base_url, encrypted_secret, hint, created_by_user_id, ${utc('created_at')}
		from provider_secret order by priority desc, provider_secret.created_at`
	);
	requireSameKey(secrets);
	const rank = (s: LegacySecret) =>
		s.provider === preferred ? -1 : PROVIDER_IDS.indexOf(s.provider);
	const ordered = secrets.toSorted((a, b) => rank(a) - rank(b));
	const taken = new Set<string>();
	for (const [i, secret] of ordered.entries()) {
		const label = secret.label?.trim() || getProvider(secret.provider)?.label || secret.provider;
		await tx.insert(providerConnection).values({
			id: secret.id,
			slug: uniqueSlug(slugify(label) || secret.provider, taken),
			provider: secret.provider,
			label,
			baseUrl: secret.base_url,
			priority: (ordered.length - 1 - i) * 10,
			encryptedKey: secret.encrypted_secret,
			// the end of a "user:password" credential is the password's
			keyHint: getProvider(secret.provider)?.optionalAuth ? null : secret.hint,
			createdByUserId: secret.created_by_user_id,
			createdAt: secret.created_at
		});
	}
	return ordered;
}

interface LegacyProject {
	service: LegacyService;
	layers: LegacyLayer[];
	tokens: { row: LegacyToken; layers: LegacyLayer[] }[];
}

async function readProjects(legacy: LegacyQuery): Promise<LegacyProject[]> {
	const policies = await legacy<LegacyLayer & { id: string }>(`select id, ${LIMITS} from policy`);
	const services = await legacy<LegacyService>(
		`select id, name, description, policy_id, provider_secret_id, ${LIMITS}, ${utc('created_at')}
		from service where deleted_at is null order by service.created_at`
	);
	const tokens = await legacy<LegacyToken>(
		`select id, service_id, name, display, hashed_token, encrypted_token, scopes, policy_id,
			created_by_user_id, ${LIMITS}, ${utc('last_used_at', 'expires_at', 'created_at')}
		from machine_token where revoked_at is null order by machine_token.created_at`
	);
	const withPreset = (row: LegacyLayer & { policy_id: string | null }): LegacyLayer[] => {
		const preset = policies.find((p) => p.id === row.policy_id);
		return preset ? [row, preset] : [row];
	};
	return services.map((service) => ({
		service,
		layers: withPreset(service),
		tokens: tokens
			.filter((t) => t.service_id === service.id)
			.map((row) => ({ row, layers: withPreset(row) }))
	}));
}

const preferences = ({ layers, tokens }: LegacyProject): (string | null)[] => {
	const all = tokens.length > 0 ? tokens.map((t) => [...t.layers, ...layers]) : [layers];
	return all.map((l) => firstSet(l, (layer) => layer.preferred_provider));
};

/** The provider every project prefers, if they agree. */
function commonPreference(projects: readonly LegacyProject[]): string | null {
	const wanted = new Set(projects.flatMap(preferences));
	return wanted.size === 1 ? [...wanted][0]! : null;
}

async function importProject(
	tx: Transaction,
	source: LegacyProject,
	target: { teamId: string; slug: string; connections: readonly LegacySecret[] }
): Promise<boolean> {
	const { service, layers, tokens } = source;
	const rates = convertRates(
		layers,
		tokens.map((t) => t.layers)
	);
	await tx.insert(project).values({
		id: service.id,
		teamId: target.teamId,
		name: service.name,
		slug: target.slug,
		description: service.description,
		...convertLimits(layers, target.connections, service.provider_secret_id),
		requestsPerMinute: rates.project,
		createdAt: service.created_at
	});
	for (const [i, { row, layers: own }] of tokens.entries()) {
		await tx.insert(token).values({
			id: row.id,
			projectId: service.id,
			name: row.name,
			display: row.display,
			hashedToken: row.hashed_token,
			encryptedToken: row.encrypted_token,
			endpoints: [...new Set(row.scopes.map((scope) => ENDPOINT_OF_SCOPE[scope] ?? scope))],
			...convertLimits(own, target.connections),
			requestsPerMinute: rates.tokens[i],
			lastUsedAt: row.last_used_at,
			expiresAt: row.expires_at,
			createdByUserId: row.created_by_user_id,
			createdAt: row.created_at
		});
	}
	return rates.moved;
}

async function importSettings(tx: Transaction, old: LegacySettings): Promise<void> {
	const budget = (value: string | null) => (Number(value ?? 0) === 0 ? null : value);
	await tx
		.update(settings)
		.set({
			dailyBudgetUsd: budget(old.daily_budget_usd),
			monthlyBudgetUsd: budget(old.monthly_budget_usd),
			cacheTtlSeconds: old.cache_ttl_seconds || null,
			tokensRecopyableDefault: old.tokens_recopyable_default,
			budgetAlertsEnabled: old.budget_alerts_enabled,
			budgetAlertThresholdPct: old.budget_alert_threshold_pct,
			budgetAlertEmail: old.budget_alert_email,
			ssoSignupEnabled: old.sso_signup_enabled
		})
		.where(eq(settings.id, 1));
}

async function importPrices(tx: Transaction, legacy: LegacyQuery): Promise<void> {
	const prices = await legacy<typeof modelPrice.$inferInsert>(
		`select id, is_default as "isDefault", model, provider,
			input_per_mtok as "inputPerMtok", output_per_mtok as "outputPerMtok",
			cache_read_per_mtok as "cacheReadPerMtok", cache_write_per_mtok as "cacheWritePerMtok",
			long_input_per_mtok as "longInputPerMtok", long_output_per_mtok as "longOutputPerMtok",
			long_cache_read_per_mtok as "longCacheReadPerMtok",
			long_cache_write_per_mtok as "longCacheWritePerMtok",
			long_min_prompt_tokens as "longMinPromptTokens"
		from model_price where not is_default`
	);
	for (const row of prices) await tx.insert(modelPrice).values(row);
}

/** The spend of the current day and month. Requests of deleted services count above them. */
async function importSpend(
	tx: Transaction,
	legacy: LegacyQuery,
	projects: readonly LegacyProject[],
	teamId: string
): Promise<void> {
	const rows = await legacy<{
		service_id: string | null;
		token_id: string | null;
		today: boolean;
		spent: string;
	}>(
		`select service_id, token_id, sum(cost_usd)::text as spent,
			created_at >= date_trunc('day', now() at time zone 'UTC') as today
		from audit_log
		where created_at >= date_trunc('month', now() at time zone 'UTC') and cost_usd > 0
		group by 1, 2, 4`
	);
	const projectIds = new Set(projects.map((p) => p.service.id));
	const tokenIds = new Set(projects.flatMap((p) => p.tokens.map((t) => t.row.id)));
	const pools = new Map<string, typeof spendCounter.$inferInsert & { sum: number }>();
	const add = (scopeType: string, scopeId: string, window: 'day' | 'month', amount: number) => {
		const key = `${scopeType}:${scopeId}:${window}`;
		const windowStart = window === 'day' ? startOfUtcDay() : startOfUtcMonth();
		const pool = pools.get(key) ?? {
			...{ scopeType, scopeId, window, windowStart, spentUsd: '0' },
			sum: 0
		};
		pool.sum += amount;
		pools.set(key, pool);
	};
	for (const row of rows) {
		for (const window of row.today ? (['day', 'month'] as const) : (['month'] as const)) {
			const amount = Number(row.spent);
			add('organization', 'organization', window, amount);
			add('team', teamId, window, amount);
			if (row.service_id && projectIds.has(row.service_id)) {
				add('project', row.service_id, window, amount);
			}
			if (row.token_id && tokenIds.has(row.token_id)) add('token', row.token_id, window, amount);
		}
	}
	for (const { sum, ...pool } of pools.values()) {
		await tx.insert(spendCounter).values({ ...pool, spentUsd: sum.toFixed(9) });
	}
}

/** Copies everything in one transaction, so a failed import leaves the target empty. */
export async function importLegacy(legacy: LegacyQuery): Promise<ImportReport> {
	const [oldSettings] = await legacy<LegacySettings>('select * from settings where id = 1');
	const projects = await readProjects(legacy);
	const preferred = commonPreference(projects);
	return db.transaction(async (tx) => {
		const [home] = await tx.select({ id: team.id }).from(team).where(isNull(team.deletedAt));
		if (!home) throw new Error('The new database has no team to import into');
		const users = await importUsers(tx, legacy, oldSettings ?? null);
		const connections = await importConnections(tx, legacy, preferred);
		if (oldSettings) await importSettings(tx, oldSettings);
		await importPrices(tx, legacy);

		// the empty project of a new installation; the old services take its place
		if (projects.length > 0) await tx.delete(project).where(eq(project.teamId, home.id));
		const notes: Note[] = [];
		const taken = new Set<string>();
		for (const source of projects) {
			const { id, name } = source.service;
			const note = (text: string) => notes.push({ projectId: id, name, text });
			const slug = uniqueSlug(slugFor(name), taken);
			if (await importProject(tx, source, { teamId: home.id, slug, connections })) {
				note(
					'Some tokens had a higher rate limit than the project. The limit now sits on each token, and new tokens have none.'
				);
			}
			const wanted = preferences(source).find((p) => p !== null && p !== connections[0]?.provider);
			if (wanted && connections.some((c) => c.provider === wanted)) {
				note(
					`Preferred the provider "${wanted}", but not every project did. Restrict its connections or use an alias.`
				);
			}
		}
		await importSpend(tx, legacy, projects, home.id);

		const report = {
			users,
			connections: connections.length,
			projects: projects.length,
			tokens: projects.reduce((sum, p) => sum + p.tokens.length, 0),
			notes
		};
		await writeAudit(tx, null, {
			action: 'import.run',
			targetType: 'settings',
			detail: summary(report)
		});
		for (const { projectId, name, text } of notes) {
			await writeAudit(tx, null, {
				action: 'import.note',
				targetType: 'project',
				targetId: projectId,
				targetName: name,
				teamId: home.id,
				projectId,
				detail: text
			});
		}
		return report;
	});
}

const summary = (r: Omit<ImportReport, 'notes'>) =>
	`${r.users} users, ${r.connections} connections, ${r.projects} projects, ${r.tokens} tokens`;

/** Whether nobody has used this installation yet. */
async function isUnused(): Promise<boolean> {
	for (const table of [user, providerConnection, token]) {
		if ((await db.select({ id: table.id }).from(table).limit(1)).length > 0) return false;
	}
	return true;
}

/**
 * Imports from `database` on the same server: the configuration into an installation
 * nobody uses yet, and the request log once after it. Later runs do nothing, so the
 * variable may stay set. Runs under the migration lock.
 */
export async function importLegacyDatabase(database: string): Promise<void> {
	const fresh = await isUnused();
	if (!fresh && !(await isHistoryMissing())) {
		console.log('[import] Skipped: there is nothing left to import. Remove IMPORT_POSTGRES_DB.');
		return;
	}
	const client = postgres({ ...connectionOptions, database, max: 1 });
	const readLegacy = <T>(run: (legacy: LegacyQuery) => Promise<T>) =>
		client.begin('isolation level repeatable read read only', async (sql) => {
			const legacy: LegacyQuery = async <R>(statement: string) =>
				[...(await sql.unsafe(statement))] as R[];
			await requireLegacyVersion(legacy, database);
			return run(legacy);
		}) as Promise<T>;
	try {
		if (fresh) {
			const report = await readLegacy(importLegacy);
			console.log(`[import] Imported from "${database}": ${summary(report)}`);
			for (const { name, text } of report.notes) {
				console.warn(`[import] Project "${name}": ${text}`);
			}
		}
		console.log('[import] Copying the request log, which can take a few minutes');
		const requests = await readLegacy(importHistory);
		console.log(`[import] Imported ${requests} requests from "${database}"`);
	} finally {
		await client.end({ timeout: 5 });
	}
}
