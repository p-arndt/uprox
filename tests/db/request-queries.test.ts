import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import { listRequestPage, listRequests } from '#lib/server/request-queries.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import { createOwner, request, type Owner } from '../fixtures/traffic';

const ALL: Visibility = { all: true };
const hoursAgo = (hours: number) => sql`now() - make_interval(hours => ${hours})`;

describe('listRequestPage (real SQL)', () => {
	let a: Owner;
	let b: Owner;

	beforeEach(async () => {
		await db.delete(requestLog);
		a = await createOwner('ci-bot');
		b = await createOwner('other');
		await db.insert(requestLog).values([
			{ ...request(a, { model: 'gpt-4o', provider: 'openai' }), createdAt: hoursAgo(1) },
			{ ...request(a, { model: 'gpt-4o', status: 'deny' }), createdAt: hoursAgo(2) },
			{ ...request(b, { status: 'error', detail: '50% off' }), createdAt: hoursAgo(30) }
		]);
	});

	it('returns visible rows newest first with their names', async () => {
		const { entries, nextCursor } = await listRequestPage(ALL, {});
		expect(entries.map((e) => e.status)).toEqual(['ok', 'deny', 'error']);
		expect(entries[0]).toMatchObject({
			tokenName: 'ci-bot-token',
			projectName: 'ci-bot-project',
			teamName: 'ci-bot-team'
		});
		expect(nextCursor).toBeNull();
	});

	it('never returns rows outside the visibility', async () => {
		const only: Visibility = { all: false, teamIds: [], projectIds: [b.projectId] };
		expect(await listRequests(only)).toHaveLength(1);
		expect(await listRequests({ all: false, teamIds: [], projectIds: [] })).toEqual([]);
		expect((await listRequestPage(only, { projectId: a.projectId })).entries).toEqual([]);
	});

	it('filters by status, range, project and text, matching wildcards literally', async () => {
		const count = async (filter: Parameters<typeof listRequestPage>[1]) =>
			(await listRequestPage(ALL, filter)).entries.length;
		expect(await count({ status: 'denied' })).toBe(1);
		expect(await count({ range: '24h' })).toBe(2);
		expect(await count({ projectId: b.projectId })).toBe(1);
		expect(await count({ q: 'CI-BOT' })).toBe(2);
		expect(await count({ q: '50%' })).toBe(1);
		expect(await count({ q: 'gpt_4o' })).toBe(0);
	});

	it('pages with a cursor without skipping or repeating rows sharing a timestamp', async () => {
		await db.delete(requestLog);
		await db
			.insert(requestLog)
			.values(Array.from({ length: 5 }, () => ({ ...request(a), createdAt: hoursAgo(0) })));
		const first = await listRequestPage(ALL, {}, 3);
		const rest = await listRequestPage(ALL, { cursor: first.nextCursor! }, 3);
		expect(new Set([...first.entries, ...rest.entries].map((e) => e.id)).size).toBe(5);
		expect(rest.nextCursor).toBeNull();
	});
});
