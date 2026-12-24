import { eq, isNull } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUILT_IN_ROLES, ORGANIZATION } from '#lib/permissions.ts';
import type { Actor } from '#lib/server/access.ts';
import { createAlias, listAliases, updateAlias } from '#lib/server/aliases.ts';
import { refuseLegacyDatabase, seedConfiguration } from '#lib/server/bootstrap.ts';
import {
	createConnection,
	deleteConnection,
	listConnections,
	rotateConnectionKey,
	updateConnection
} from '#lib/server/connections.ts';
import { decrypt } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { project, providerConnection, role, team } from '#lib/server/db/schema.ts';
import { createProject, deleteProject, getProject, updateProject } from '#lib/server/projects.ts';
import { getSettings, updateSettings } from '#lib/server/settings.ts';
import { createTeam, deleteTeam, updateTeam } from '#lib/server/teams.ts';
import { sql } from 'drizzle-orm';
import { auditOf, FORBIDDEN, person, seedHierarchy, type Hierarchy } from '../setup/console';

let h: Hierarchy;
let owner: Actor;
let admin: Actor;
let lead: Actor;
beforeAll(async () => {
	h = await seedHierarchy();
	owner = await person(['owner', ORGANIZATION]);
	admin = await person(['admin', ORGANIZATION]);
	lead = await person(['admin', h.scope.teamA]);
});

describe('bootstrap', () => {
	it('syncs built-in roles and never recreates the default team', async () => {
		await db.update(role).set({ permissions: [], name: 'x' }).where(eq(role.key, 'viewer'));
		const teams = await db.select().from(team);
		await seedConfiguration();
		expect(await db.select().from(team)).toHaveLength(teams.length);
		const roles = await db.select().from(role);
		expect(roles).toHaveLength(BUILT_IN_ROLES.length);
		expect(roles.find((r) => r.key === 'viewer')?.permissions).toContain('usage.read');
	});

	it('refuses a database with older migrations', async () => {
		await expect(refuseLegacyDatabase()).resolves.toBeUndefined();
		await db.execute(
			sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('old', 1795644785155)`
		);
		await expect(refuseLegacyDatabase()).rejects.toThrow(/uprox 0\.x/);
		await db.execute(sql`delete from drizzle.__drizzle_migrations where hash = 'old'`);
	});
});

describe('teams and projects', () => {
	it('let a team admin run projects in their team only', async () => {
		const { id } = await createProject(lead, { teamId: h.teamA, name: 'Chat Bot' });
		expect(await getProject(lead.access, id)).toMatchObject({ slug: 'chat-bot', teamName: 'A' });
		await expect(createProject(lead, { teamId: h.teamB, name: 'x' })).rejects.toMatchObject(
			FORBIDDEN
		);
		await expect(createTeam(lead, { name: 'C' })).rejects.toMatchObject(FORBIDDEN);
		await expect(updateTeam(lead, h.teamA, { name: 'Mine' })).rejects.toMatchObject(FORBIDDEN);
		await updateTeam(lead, h.teamA, { limits: { dailyBudgetUsd: 5 } });
		await expect(
			updateTeam(lead, h.teamB, { limits: { dailyBudgetUsd: 5 } })
		).rejects.toMatchObject(FORBIDDEN);
	});

	it('do not let a project escape the limits of its team', async () => {
		await expect(updateProject(lead, h.a1, { teamId: h.teamB })).rejects.toMatchObject(FORBIDDEN);
		const projectAdmin = await person(['admin', h.scope.a1], ['admin', h.scope.teamB]);
		await expect(updateProject(projectAdmin, h.a1, { teamId: h.teamB })).rejects.toMatchObject(
			FORBIDDEN
		);
	});

	it('reject duplicate names, also through a rename, and accept any script', async () => {
		await expect(createProject(admin, { teamId: h.teamA, name: 'a1' })).rejects.toMatchObject({
			status: 409,
			field: 'name'
		});
		await expect(updateProject(admin, h.a2, { name: 'A1' })).rejects.toThrow(/already exists/);
		await createTeam(admin, { name: '日本' });
		await createTeam(admin, { name: '東京' });
		await expect(createTeam(admin, { name: '日本' })).rejects.toThrow(/already exists/);
	});

	it('creates a new team together with its project, or neither', async () => {
		const { id } = await createProject(admin, { newTeam: 'Marketing', name: 'Newsletter' });
		expect(await getProject(admin.access, id)).toMatchObject({ teamName: 'Marketing' });
		await expect(
			createProject(admin, { newTeam: 'Marketing', name: 'Other' })
		).rejects.toMatchObject({ status: 409, field: 'newTeam' });
		await expect(createProject(lead, { newTeam: 'Mine', name: 'x' })).rejects.toMatchObject(
			FORBIDDEN
		);
		await expect(
			createProject(admin, { newTeam: 'Orphan', name: 'x', limits: { dailyBudgetUsd: -1 } })
		).rejects.toMatchObject({ status: 400 });
		expect(await db.select().from(team).where(eq(team.name, 'Orphan'))).toEqual([]);
	});

	it('keep a team with projects, the last project and the last team', async () => {
		await expect(deleteTeam(admin, h.teamB)).rejects.toThrow(/Move or delete/);
		const live = await db.select().from(project).where(isNull(project.deletedAt));
		for (const p of live.slice(1)) await deleteProject(admin, p.id);
		await expect(deleteProject(admin, live[0]!.id)).rejects.toThrow(/last project/);
	});
});

describe('settings', () => {
	it('split limits from switches', async () => {
		await updateSettings(admin, { limits: { monthlyBudgetUsd: 100 } });
		await expect(updateSettings(admin, { ssoSignupEnabled: false })).rejects.toMatchObject(
			FORBIDDEN
		);
		await expect(
			updateSettings(lead, { limits: { monthlyBudgetUsd: null } })
		).rejects.toMatchObject(FORBIDDEN);
		await updateSettings(owner, { ssoSignupEnabled: false, budgetAlertEmail: ' ops@x.io ' });
		expect(await getSettings()).toMatchObject({
			monthlyBudgetUsd: 100,
			ssoSignupEnabled: false,
			budgetAlertEmail: 'ops@x.io'
		});
		expect((await auditOf('settings.update')).map((e) => e.detail)).toEqual([
			'monthlyBudgetUsd',
			'budgetAlertEmail, ssoSignupEnabled'
		]);
		await expect(updateSettings(owner, { budgetAlertThresholdPct: 0 })).rejects.toThrow(/1 to 100/);
	});
});

describe('connections', () => {
	const KEY = 'sk-proj-0123456789abcdef';
	const make = (extra: object = {}) =>
		createConnection(admin, { provider: 'openai', label: 'OpenAI', key: KEY, ...extra });
	const stored = async (id: string) =>
		(await db.select().from(providerConnection).where(eq(providerConnection.id, id)))[0]!;

	it('encrypt the key and never return it', async () => {
		const { id, slug } = await make();
		expect(slug).toBe('openai');
		const row = await stored(id);
		expect(decrypt(row.encryptedKey)).toBe(KEY);
		const seen = await listConnections(admin.access);
		expect(JSON.stringify(seen)).not.toContain(KEY);
		expect(JSON.stringify(seen)).not.toContain(row.encryptedKey);
		expect(seen[0]?.keyHint).toBe('cdef');
		expect((await listConnections(lead.access))[0]).toMatchObject({ slug, keyHint: null });
		expect(await listConnections((await person()).access)).toEqual([]);
		expect(JSON.stringify(await auditOf('connection.create'))).not.toContain(KEY);
	});

	it('need connections.write on the organization', async () => {
		await expect(
			createConnection(lead, { provider: 'openai', label: 'x', key: KEY })
		).rejects.toMatchObject(FORBIDDEN);
	});

	it.each([
		[{ provider: 'nope' }, /Unknown provider/],
		[{ slug: 'Bad_Slug' }, /lower-case/],
		[{ slug: 'openai' }, /slug/],
		[{ slug: 's1', key: '' }, /key is required/],
		[{ slug: 's1', key: 'a\nb' }, /invalid characters/],
		[{ slug: 's1', baseUrl: 'https://x.io' }, /fixed address/],
		[{ slug: 's1', provider: 'azure' }, /Base URL is required/],
		[{ slug: 's1', provider: 'azure', baseUrl: 'http://x.io' }, /must use https/],
		[{ slug: 's1', provider: 'azure', baseUrl: 'https://u:p@x.io' }, /not in the URL/],
		[{ slug: 's1', provider: 'custom', baseUrl: 'https://x.io/v1?k=1' }, /query/],
		[{ slug: 's1', provider: 'custom', baseUrl: 'ftp://x.io' }, /must start with/],
		[{ slug: 's1', priority: 1.5 }, /whole number/]
	])('reject %j', async (extra, message) => {
		await expect(make(extra)).rejects.toThrow(message);
	});

	it('allow http and no key for Ollama', async () => {
		const { id } = await createConnection(admin, {
			provider: 'ollama',
			label: 'GPU',
			baseUrl: 'http://gpu:11434/',
			nativeResponses: true
		});
		expect(await stored(id)).toMatchObject({
			baseUrl: 'http://gpu:11434',
			keyHint: null,
			nativeResponses: true
		});
	});

	it('do not send a stored key to another host', async () => {
		const { id } = await make({
			provider: 'custom',
			slug: 'groq',
			baseUrl: 'https://api.groq.com/openai/v1'
		});
		await updateConnection(admin, id, { baseUrl: 'https://api.groq.com/v2', label: 'Groq' });
		await expect(
			updateConnection(admin, id, { baseUrl: 'https://evil.example/v1' })
		).rejects.toMatchObject({ field: 'key' });
		await rotateConnectionKey(admin, id, 'another-key-0123456789');
		expect(await stored(id)).toMatchObject({ label: 'Groq', keyHint: '6789' });
	});

	it('leave every allowlist on delete without widening it', async () => {
		const { id } = await make({ slug: 'temp' });
		await updateProject(
			admin,
			(await db.select().from(project).where(isNull(project.deletedAt)))[0]!.id,
			{
				limits: { allowedConnections: [id] }
			}
		);
		await expect(
			updateSettings(admin, {
				limits: { allowedConnections: ['0b6c1f0e-2f7a-4d8e-9a51-3c2b1d0e9f87'] }
			})
		).rejects.toThrow(/Unknown connection/);
		await deleteConnection(admin, id);
		const [left] = await db.select().from(project).where(isNull(project.deletedAt));
		expect(left?.allowedConnections).toEqual([]);
	});

	it('stay while an alias names them', async () => {
		const { id } = await make({ slug: 'azure-eu' });
		const alias = await createAlias(admin, {
			name: 'smart',
			targets: ['azure-eu/gpt-6.2-sol', ' claude-opus-5-6 ', 'claude-opus-5-6', '']
		});
		expect((await listAliases(lead.access))[0]?.targets).toEqual([
			'azure-eu/gpt-6.2-sol',
			'claude-opus-5-6'
		]);
		await expect(deleteConnection(admin, id)).rejects.toThrow(/smart/);
		await expect(updateConnection(admin, id, { slug: 'azure' })).rejects.toThrow(/smart/);
		await updateAlias(admin, alias.id, { name: 'smart', targets: ['meta-llama/llama-4'] });
		await deleteConnection(admin, id);
	});
});

describe('aliases', () => {
	it.each([
		[{ name: '', targets: ['x'] }, /Name is required/],
		[{ name: 'a b', targets: ['x'] }, /spaces/],
		[{ name: 'a', targets: [] }, /at least one/],
		[{ name: 'a', targets: ['gpt-*'] }, /\*/],
		[{ name: 'a', targets: ['openai/'] }, /end with/],
		[{ name: 'a', targets: ['a'] }, /other than itself/],
		[{ name: 'openai/x', targets: ['y'] }, /slug of a connection/]
	])('reject %j', async (input, message) => {
		await expect(createAlias(admin, input)).rejects.toThrow(message);
	});

	it('need connections.write', async () => {
		await expect(createAlias(lead, { name: 'a', targets: ['x'] })).rejects.toMatchObject(FORBIDDEN);
	});
});
