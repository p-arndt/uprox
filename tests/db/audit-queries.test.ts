import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken } from '#lib/server/db/schema.ts';
import { createProject } from '#lib/server/projects.ts';
import {
	getAuditEntry,
	getAuditVolume,
	listAudit,
	listAuditPage
} from '#lib/server/audit-queries.ts';
import { defaultEnvironment, defaultTeamId } from './fixtures.ts';

const hoursAgo = (hours: number) => sql`now() - make_interval(hours => ${hours})`;

describe('listAuditPage (real SQL)', () => {
	let tokenId: string;

	beforeEach(async () => {
		await db.delete(auditLog);
		const svc = await createProject({
			teamId: await defaultTeamId(),
			name: `svc-${crypto.randomUUID()}`
		});
		const [token] = await db
			.insert(machineToken)
			.values({
				projectId: svc!.id,
				environmentId: defaultEnvironment(svc!.id),
				name: 'ci-bot',
				display: 'uprox_live_x…',
				hashedToken: `hash-${crypto.randomUUID()}`
			})
			.returning();
		tokenId = token!.id;

		await db.insert(auditLog).values([
			{
				action: 'gateway.chat',
				status: 'ok',
				provider: 'openai',
				model: 'gpt-4o',
				projectId: svc!.id,
				environmentId: defaultEnvironment(svc!.id),
				tokenId,
				createdAt: hoursAgo(1)
			},
			{ action: 'gateway.chat', status: 'deny', model: 'gpt-4o', tokenId, createdAt: hoursAgo(2) },
			{ action: 'gateway.embeddings', status: 'error', detail: '50% off', createdAt: hoursAgo(3) },
			{ action: 'token.revoke', status: 'ok', tokenId, createdAt: hoursAgo(4) },
			{ action: 'template.delete', status: 'ok', detail: 'strict', createdAt: hoursAgo(48) }
		]);
	});

	it('returns everything newest first with token and project names', async () => {
		const { entries, nextCursor } = await listAuditPage({}, null);

		expect(entries.map((e) => e.action)).toEqual([
			'gateway.chat',
			'gateway.chat',
			'gateway.embeddings',
			'token.revoke',
			'template.delete'
		]);
		expect(entries[0]).toMatchObject({ tokenName: 'ci-bot', provider: 'openai' });
		expect(entries[0]!.projectName).toMatch(/^svc-/);
		expect(nextCursor).toBeNull();
	});

	it('returns the token split for each row', async () => {
		await db.delete(auditLog);
		await db.insert(auditLog).values({
			action: 'gateway.chat',
			status: 'ok',
			inputTokens: 1700,
			outputTokens: 233,
			providerCachedTokens: 900,
			cacheWriteTokens: 40
		});

		const [row] = (await listAuditPage({}, null)).entries;
		expect(row).toMatchObject({
			inputTokens: 1700,
			outputTokens: 233,
			providerCachedTokens: 900,
			cacheWriteTokens: 40
		});
	});

	it('filters by status class: 2xx by code, denials by decision, 5xx by code or error', async () => {
		await db.delete(auditLog);
		await db.insert(auditLog).values([
			{ action: 'gateway.chat', status: 'allow', statusCode: 200 },
			{ action: 'gateway.chat', status: 'deny', statusCode: 403 },
			{ action: 'gateway.chat', status: 'error', statusCode: 502 },
			{ action: 'gateway.chat', status: 'ok', statusCode: 429 }
		]);

		expect((await listAuditPage({ status: '2xx' }, null)).entries).toHaveLength(1);
		expect((await listAuditPage({ status: 'denied' }, null)).entries).toHaveLength(1);
		expect((await listAuditPage({ status: '5xx' }, null)).entries).toHaveLength(1);
		expect((await listAuditPage({ status: '4xx' }, null)).entries).toHaveLength(1);
	});

	it('filters by kind and time range', async () => {
		expect((await listAuditPage({ kind: 'gateway' }, null)).entries).toHaveLength(3);
		expect((await listAuditPage({ kind: 'admin' }, null)).entries.map((e) => e.action)).toEqual([
			'token.revoke',
			'template.delete'
		]);
		expect((await listAuditPage({ range: '24h' }, null)).entries).toHaveLength(4);
		expect((await listAuditPage({ range: '1h', kind: 'admin' }, null)).entries).toHaveLength(0);
	});

	it('searches across joined names and matches LIKE wildcards literally', async () => {
		expect((await listAuditPage({ q: 'CI-BOT' }, null)).entries).toHaveLength(3);
		expect((await listAuditPage({ q: 'openai' }, null)).entries).toHaveLength(1);
		expect((await listAuditPage({ q: '50%' }, null)).entries).toHaveLength(1);
		// "_" must not act as a single-character wildcard
		expect((await listAuditPage({ q: 'gpt_4o' }, null)).entries).toHaveLength(0);
	});

	it('pages with a cursor without skipping or repeating rows', async () => {
		const first = await listAuditPage({}, null, 2);
		expect(first.entries).toHaveLength(2);
		expect(first.nextCursor).toBe(first.entries[1]!.id);

		const second = await listAuditPage({ cursor: first.nextCursor! }, null, 2);
		const third = await listAuditPage({ cursor: second.nextCursor! }, null, 2);
		expect(third.nextCursor).toBeNull();

		const ids = [...first.entries, ...second.entries, ...third.entries].map((e) => e.id);
		expect(ids).toEqual((await listAudit(10, null)).map((e) => e.id));
	});

	it('orders rows sharing a timestamp stably across pages', async () => {
		await db.delete(auditLog);
		await db.insert(auditLog).values(
			Array.from({ length: 5 }, () => ({
				action: 'gateway.chat',
				status: 'ok',
				createdAt: hoursAgo(0)
			}))
		);

		const first = await listAuditPage({}, null, 3);
		const rest = await listAuditPage({ cursor: first.nextCursor! }, null, 3);
		const ids = [...first.entries, ...rest.entries].map((e) => e.id);
		expect(new Set(ids).size).toBe(5);
		expect(rest.nextCursor).toBeNull();
	});
});

describe('volume and entry reads (real SQL)', () => {
	const now = new Date();
	const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

	beforeEach(async () => {
		await db.delete(auditLog);
	});

	it('buckets requests in the window, with denials and errors counted apart', async () => {
		await db.insert(auditLog).values([
			{ action: 'gateway.chat', status: 'ok', statusCode: 200, createdAt: minutesAgo(10) },
			{ action: 'gateway.chat', status: 'ok', statusCode: 200, createdAt: minutesAgo(10) },
			{ action: 'gateway.chat', status: 'deny', statusCode: 403, createdAt: minutesAgo(10) },
			{ action: 'gateway.chat', status: 'error', statusCode: 502, createdAt: minutesAgo(30) },
			{ action: 'gateway.chat', status: 'ok', statusCode: 200, createdAt: minutesAgo(180) }
		]);

		const volume = await getAuditVolume({ range: '1h' }, null, {}, now);
		const total = volume.buckets.reduce((sum, b) => sum + b.requests, 0);
		expect(total).toBe(4);
		expect(volume.buckets.reduce((sum, b) => sum + b.denied, 0)).toBe(1);
		expect(volume.buckets.reduce((sum, b) => sum + b.errors, 0)).toBe(1);
		// every bucket in the window is present, empty ones included
		const gaps = new Set(volume.buckets.slice(1).map((b, i) => b.t - volume.buckets[i]!.t));
		expect([...gaps]).toEqual([volume.stepMs]);

		const busy = volume.buckets.find(
			(b) => b.t === Math.floor(minutesAgo(10).getTime() / volume.stepMs) * volume.stepMs
		);
		expect(busy).toMatchObject({ requests: 3, denied: 1, errors: 0 });
	});

	it('returns an entry only to callers who can see its team', async () => {
		const svc = await createProject({
			teamId: await defaultTeamId(),
			name: `svc-${crypto.randomUUID()}`
		});
		const [row] = await db
			.insert(auditLog)
			.values({
				action: 'gateway.chat',
				status: 'ok',
				statusCode: 200,
				projectId: svc!.id,
				teamId: await defaultTeamId(),
				inputTokens: 1700,
				outputTokens: 233
			})
			.returning();
		const otherTeam = { teamIds: [crypto.randomUUID()], userId: null };
		const ownTeam = { teamIds: [await defaultTeamId()], userId: null };

		expect(await getAuditEntry(row!.id, otherTeam)).toBeNull();
		expect(await getAuditEntry(row!.id, ownTeam)).toMatchObject({ id: row!.id, inputTokens: 1700 });
		expect(await getAuditEntry(row!.id, null)).toMatchObject({ id: row!.id });
		expect(await getAuditEntry('not-a-uuid', null)).toBeNull();
	});
});
