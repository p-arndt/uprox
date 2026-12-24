/**
 * Fills an empty database with a believable company: teams, projects, tokens,
 * people with different roles, connections, aliases and weeks of traffic.
 *
 *   pnpm seed [--days=60] [--requests=20000]
 *
 * It refuses a database that already has users. All accounts share one password:
 *   owner@example.com   owner of the organization
 *   admin@example.com   admin of the organization
 *   dana@example.com    admin of the team "Customer care"
 *   devin@example.com   developer in the project "Support assistant"
 *   vera@example.com    viewer of the team "Data platform"
 *   nora@example.com    no role yet
 */
import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from '../src/lib/server/db/schema.ts';
import { BUILT_IN_ROLES, type RoleKey } from '../src/lib/permissions.ts';
import {
	contextTierForPromptTokens,
	costFromPrice,
	DEFAULT_MODEL_PRICES,
	resolvePrice
} from '../src/lib/server/model-prices.ts';

const PASSWORD = 'uprox-demo-1234';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function numberFlag(name: string, fallback: number): number {
	const raw = process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
	const value = raw === undefined ? fallback : Number(raw);
	if (!Number.isInteger(value) || value < 1)
		throw new Error(`--${name} must be a positive integer`);
	return value;
}

const DAYS = numberFlag('days', 60);
const REQUESTS = numberFlag('requests', 20_000);

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} must be set (see .env.example)`);
	return value;
}

// A fixed seed, so screenshots and tests see the same company every time.
let state = 0x5eed;
function random(): number {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min: number, max: number) => min + random() * (max - min);
/** Spreads values over orders of magnitude, as token counts do. */
const logBetween = (min: number, max: number) =>
	Math.round(Math.exp(between(Math.log(min), Math.log(max))));

function weighted<T extends { weight: number }>(items: readonly T[]): T {
	let roll = random() * items.reduce((sum, i) => sum + i.weight, 0);
	for (const item of items) if ((roll -= item.weight) <= 0) return item;
	return items[items.length - 1]!;
}

function encrypt(plaintext: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv(
		'aes-256-gcm',
		Buffer.from(required('ENCRYPTION_KEY'), 'base64'),
		iv
	);
	const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

const usd = (value: number) => value.toFixed(9);

const client = postgres({
	host: required('POSTGRES_HOST'),
	port: Number(process.env.POSTGRES_PORT ?? 5432),
	user: required('POSTGRES_USER'),
	password: required('POSTGRES_PASSWORD'),
	database: required('POSTGRES_DB'),
	onnotice: () => {}
});
const db = drizzle(client, { schema });

const CONNECTIONS = [
	{ slug: 'openai', provider: 'openai', label: 'OpenAI', priority: 10, baseUrl: null },
	{ slug: 'anthropic', provider: 'anthropic', label: 'Anthropic', priority: 10, baseUrl: null },
	{ slug: 'gemini', provider: 'gemini', label: 'Google Gemini', priority: 0, baseUrl: null },
	{
		slug: 'azure-eu',
		provider: 'azure',
		label: 'Azure Sweden',
		priority: 0,
		baseUrl: 'https://example-eu.openai.azure.com'
	}
] as const;

const MODELS = [
	{ model: 'gpt-6.2-sol', slug: 'openai', weight: 30 },
	{ model: 'claude-opus-5-5', slug: 'anthropic', weight: 22 },
	{ model: 'claude-sonnet-5-5', slug: 'anthropic', weight: 18 },
	{ model: 'gpt-6-luna', slug: 'openai', weight: 16 },
	{ model: 'gemini-3.8-flash', slug: 'gemini', weight: 9 },
	{ model: 'gpt-5.6-terra', slug: 'azure-eu', weight: 5 }
] as const;

const TEAMS = [
	{
		name: 'Customer care',
		slug: 'customer-care',
		monthly: 900,
		projects: [
			{
				name: 'Support assistant',
				weight: 34,
				monthly: 400,
				environments: ['production', 'staging']
			},
			{ name: 'Mail triage', weight: 14, monthly: null, environments: ['production'] }
		]
	},
	{
		name: 'Data platform',
		slug: 'data-platform',
		monthly: null,
		projects: [
			{
				name: 'Contract search',
				weight: 22,
				monthly: 250,
				environments: ['production', 'development']
			},
			{ name: 'Nightly summaries', weight: 12, monthly: null, environments: ['production'] }
		]
	},
	{
		name: 'Engineering',
		slug: 'engineering',
		monthly: 1500,
		projects: [
			{ name: 'Coding agents', weight: 40, monthly: null, environments: ['production', 'ci'] }
		]
	}
];

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

interface DemoToken {
	id: string;
	teamId: string;
	projectId: string;
	projectName: string;
	environment: string;
	weight: number;
}

async function seedOrganization() {
	const roleIds = new Map<RoleKey, string>();
	for (const r of BUILT_IN_ROLES) {
		const [row] = await db
			.insert(schema.role)
			.values({ ...r, permissions: [...r.permissions], builtIn: true })
			.onConflictDoUpdate({ target: schema.role.key, set: { name: r.name } })
			.returning({ id: schema.role.id });
		roleIds.set(r.key, row!.id);
	}
	await db
		.insert(schema.settings)
		.values({ id: 1, monthlyBudgetUsd: usd(2500), budgetAlertsEnabled: true })
		.onConflictDoUpdate({ target: schema.settings.id, set: { monthlyBudgetUsd: usd(2500) } });

	const password = await hashPassword(PASSWORD);
	const userIds = new Map<string, string>();
	for (const [name, email] of [
		['Olivia Brandt', 'owner@example.com'],
		['Adam Keller', 'admin@example.com'],
		['Dana Vogel', 'dana@example.com'],
		['Devin Roth', 'devin@example.com'],
		['Vera Lindt', 'vera@example.com'],
		['Nora Falk', 'nora@example.com']
	] as const) {
		const [row] = await db
			.insert(schema.user)
			.values({ name, email, emailVerified: true })
			.returning({ id: schema.user.id });
		await db.insert(schema.account).values({
			accountId: row!.id,
			providerId: 'credential',
			userId: row!.id,
			password,
			updatedAt: new Date()
		});
		userIds.set(email, row!.id);
	}
	return { roleIds, userIds };
}

async function seedConnections(createdByUserId: string): Promise<Map<string, string>> {
	const ids = new Map<string, string>();
	for (const c of CONNECTIONS) {
		const [row] = await db
			.insert(schema.providerConnection)
			.values({ ...c, encryptedKey: encrypt('demo-key-0000'), keyHint: '0000', createdByUserId })
			.returning({ id: schema.providerConnection.id });
		ids.set(c.slug, row!.id);
	}
	await db.insert(schema.modelAlias).values([
		{ name: 'smart', targets: ['anthropic/claude-opus-5-5', 'openai/gpt-6.2-sol'] },
		{ name: 'fast', targets: ['gpt-6-luna', 'gemini-3.8-flash'] }
	]);
	return ids;
}

async function seedTeams(createdByUserId: string) {
	// The bootstrap may have created "Default" already; the demo replaces it.
	await db.delete(schema.project);
	await db.delete(schema.team);
	const teamIds = new Map<string, string>();
	const projectIds = new Map<string, string>();
	const tokens: DemoToken[] = [];
	const createdAt = new Date(Date.now() - (DAYS + 3) * DAY);
	for (const t of TEAMS) {
		const [team] = await db
			.insert(schema.team)
			.values({
				name: t.name,
				slug: t.slug,
				monthlyBudgetUsd: t.monthly ? usd(t.monthly) : null,
				createdAt
			})
			.returning({ id: schema.team.id });
		teamIds.set(t.name, team!.id);
		for (const p of t.projects) {
			const [project] = await db
				.insert(schema.project)
				.values({
					teamId: team!.id,
					name: p.name,
					slug: slugify(p.name),
					monthlyBudgetUsd: p.monthly ? usd(p.monthly) : null,
					createdAt
				})
				.returning({ id: schema.project.id });
			projectIds.set(p.name, project!.id);
			for (const [i, environment] of p.environments.entries()) {
				const secret = randomBytes(32).toString('base64url');
				const [token] = await db
					.insert(schema.token)
					.values({
						projectId: project!.id,
						name: `${slugify(p.name)}-${environment}`,
						environment,
						display: `uprox_live_${secret.slice(0, 6)}…${secret.slice(-4)}`,
						hashedToken: createHash('sha256').update(`uprox_live_${secret}`).digest('hex'),
						dailyBudgetUsd: i > 0 ? usd(5) : null,
						requestsPerMinute: i > 0 ? 60 : null,
						expiresAt: i > 0 ? new Date(Date.now() + 6 * DAY) : null,
						createdByUserId,
						createdAt
					})
					.returning({ id: schema.token.id });
				tokens.push({
					id: token!.id,
					teamId: team!.id,
					projectId: project!.id,
					projectName: p.name,
					environment,
					weight: p.weight * (i > 0 ? 0.15 : 1)
				});
			}
		}
	}
	return { teamIds, projectIds, tokens };
}

/** Growing traffic, quiet nights and weekends, never in the future. */
function requestTime(): Date {
	for (;;) {
		const at = new Date(Date.now() - (1 - Math.sqrt(random())) * DAYS * DAY);
		const weekend = at.getUTCDay() % 6 === 0;
		const office = at.getUTCHours() >= 6 && at.getUTCHours() < 18;
		if (random() < (weekend ? 0.25 : 1) * (office ? 1 : 0.2)) return at;
	}
}

type LogRow = typeof schema.requestLog.$inferInsert;

function request(tokens: readonly DemoToken[], connections: Map<string, string>): LogRow {
	const token = weighted(tokens);
	const { model, slug } = weighted(MODELS);
	const connection = CONNECTIONS.find((c) => c.slug === slug)!;
	const messages = connection.provider === 'anthropic' && random() < 0.6;
	const row: LogRow = {
		requestId: `req_${randomUUID().replaceAll('-', '')}`,
		createdAt: requestTime(),
		endpoint: 'generate',
		route: messages ? '/v1/messages' : random() < 0.75 ? '/v1/responses' : '/v1/chat/completions',
		teamId: token.teamId,
		projectId: token.projectId,
		tokenId: token.id,
		environment: token.environment,
		provider: connection.provider,
		connectionId: connections.get(slug),
		requestedModel: slug === 'anthropic' && random() < 0.2 ? 'smart' : model,
		model,
		status: 'ok',
		statusCode: 200,
		latencyMs: 0,
		streamed: random() < 0.7,
		translated: !messages && ['anthropic', 'gemini'].includes(connection.provider),
		ip: '203.0.113.42'
	};

	const roll = random();
	if (roll < 0.012) {
		return {
			...row,
			status: 'deny',
			statusCode: 429,
			latencyMs: 2,
			detail: 'Token allows 60 requests per minute'
		};
	}
	if (roll < 0.018) {
		return {
			...row,
			status: 'deny',
			statusCode: 402,
			latencyMs: 3,
			detail: `Monthly budget of project "${token.projectName}" is used up`
		};
	}
	if (roll < 0.03) {
		return {
			...row,
			status: 'error',
			statusCode: 529,
			latencyMs: Math.round(between(200, 3000)),
			detail: 'Overloaded'
		};
	}

	const inputTokens = random() < 0.004 ? logBetween(280_000, 400_000) : logBetween(200, 40_000);
	const outputTokens = logBetween(30, 3000);
	const cacheReadTokens = random() < 0.45 ? Math.round(inputTokens * between(0.3, 0.9)) : 0;
	const price = resolvePrice(DEFAULT_MODEL_PRICES, model);
	if (!price) throw new Error(`No built-in price for ${model}`);
	const cost = usd(costFromPrice(price, inputTokens, outputTokens, cacheReadTokens));
	if (random() < 0.05) {
		return {
			...row,
			latencyMs: Math.round(between(2, 9)),
			costUsd: usd(0),
			savedUsd: cost,
			savedInputTokens: inputTokens,
			savedOutputTokens: outputTokens,
			detail: 'cache hit'
		};
	}
	const firstByteMs = logBetween(180, 1800);
	return {
		...row,
		inputTokens,
		outputTokens,
		cacheReadTokens,
		costUsd: cost,
		contextTier: contextTierForPromptTokens(price, inputTokens),
		firstByteMs,
		latencyMs: firstByteMs + Math.round(outputTokens * between(6, 14))
	};
}

async function seedTraffic(tokens: readonly DemoToken[], connections: Map<string, string>) {
	const rows = Array.from({ length: REQUESTS }, () => request(tokens, connections));
	for (let i = 0; i < rows.length; i += 1000) {
		await db.insert(schema.requestLog).values(rows.slice(i, i + 1000));
	}
	// The gateway keeps these while it runs; here they are derived from the rows.
	await client`
		insert into spend_counter (scope_type, scope_id, budget_window, window_start, spent_usd)
		select s.scope, s.id, w.name, date_trunc(w.name, r.created_at, 'UTC'), sum(r.cost_usd)
		from request_log r
		cross join lateral (values
			('organization', 'organization'), ('team', r.team_id::text),
			('project', r.project_id::text), ('token', r.token_id::text)
		) s(scope, id)
		cross join (values ('day'), ('month')) w(name)
		where r.cost_usd > 0
		group by 1, 2, 3, 4
	`;
	await client`
		update token set last_used_at = u.at
		from (select token_id, max(created_at) as at from request_log group by 1) u
		where u.token_id = token.id
	`;
}

async function main() {
	await migrate(db, { migrationsFolder: 'drizzle' });
	const [existing] = await db.select({ id: schema.user.id }).from(schema.user).limit(1);
	if (existing)
		throw new Error('This database already has users. Point POSTGRES_DB at an empty one.');

	const { roleIds, userIds } = await seedOrganization();
	const owner = userIds.get('owner@example.com')!;
	const connections = await seedConnections(owner);
	const { teamIds, projectIds, tokens } = await seedTeams(owner);
	const role = (key: RoleKey) => roleIds.get(key)!;
	const user = (email: string) => userIds.get(email)!;
	await db.insert(schema.roleBinding).values([
		{ userId: owner, roleId: role('owner'), scopeType: 'organization' },
		{ userId: user('admin@example.com'), roleId: role('admin'), scopeType: 'organization' },
		{
			userId: user('dana@example.com'),
			roleId: role('admin'),
			scopeType: 'team',
			teamId: teamIds.get('Customer care')
		},
		{
			userId: user('devin@example.com'),
			roleId: role('developer'),
			scopeType: 'project',
			projectId: projectIds.get('Support assistant')
		},
		{
			userId: user('vera@example.com'),
			roleId: role('viewer'),
			scopeType: 'team',
			teamId: teamIds.get('Data platform')
		}
	]);
	await seedTraffic(tokens, connections);
	console.log(`Seeded ${REQUESTS} requests over ${DAYS} days.`);
	console.log(`Sign in as owner@example.com with "${PASSWORD}".`);
}

main()
	.catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(() => client.end());
