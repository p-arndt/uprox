import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { ORGANIZATION } from '#lib/permissions.ts';
import type { Actor } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { requestLog, settings, spendCounter } from '#lib/server/db/schema.ts';
import { sweepRequestLog } from '#lib/server/log-retention.ts';
import { getSettings, updateSettings } from '#lib/server/settings.ts';
import { createOwner, request, type Owner } from '../fixtures/traffic';
import { FORBIDDEN, person, seedHierarchy } from '../setup/console';

const NOW = new Date('2026-03-15T12:00:00Z');
const DAY = new Date('2026-03-15T00:00:00Z');
const DAYS_AGO_7 = new Date('2026-03-08T12:00:00Z');

let owner: Owner;
let actors: Actor[];
beforeAll(async () => {
	await seedHierarchy();
	owner = await createOwner('retention');
	actors = [await person(['owner', ORGANIZATION]), await person(['admin', ORGANIZATION])];
});
beforeEach(async () => {
	await db.delete(requestLog);
	await db.delete(spendCounter);
	await db.update(settings).set({ requestLogRetentionDays: null });
});

const insertAt = (createdAt: Date[]) =>
	db.insert(requestLog).values(createdAt.map((at) => request(owner, { createdAt: at })));
const count = async () => (await db.select({ id: requestLog.id }).from(requestLog)).length;

it('deletes nothing while no retention is set', async () => {
	await insertAt([new Date('2020-01-01T00:00:00Z')]);
	expect(await sweepRequestLog(NOW)).toBe(0);
	expect(await count()).toBe(1);
});

it('deletes only rows older than the cutoff, over several batches', async () => {
	await updateSettings(actors[0]!, { requestLogRetentionDays: 7 });
	const old = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, 2, 1, i)));
	const boundary = new Date(DAYS_AGO_7.getTime() - 1);
	await insertAt([...old, boundary, DAYS_AGO_7, new Date('2026-03-14T00:00:00Z')]);

	expect(await sweepRequestLog(NOW, 4)).toBe(11);
	expect(await count()).toBe(2);
	const kept = await db.select({ createdAt: requestLog.createdAt }).from(requestLog);
	expect(kept.map((r) => r.createdAt.getTime()).sort()).toEqual([
		DAYS_AGO_7.getTime(),
		new Date('2026-03-14T00:00:00Z').getTime()
	]);
	expect(await sweepRequestLog(NOW, 4)).toBe(0);
});

it('keeps requests without a price until their month is over', async () => {
	await updateSettings(actors[0]!, { requestLogRetentionDays: 1 });
	const unpriced = { costUsd: null, inputTokens: 10 };
	await db
		.insert(requestLog)
		.values([
			request(owner, { ...unpriced, createdAt: new Date('2026-03-02T00:00:00Z') }),
			request(owner, { ...unpriced, createdAt: new Date('2026-02-27T00:00:00Z') })
		]);
	expect(await sweepRequestLog(NOW)).toBe(1);
	expect(await count()).toBe(1);
});

it('leaves the budget counters alone', async () => {
	await updateSettings(actors[0]!, { requestLogRetentionDays: 1 });
	await insertAt([new Date('2026-01-01T00:00:00Z')]);
	await db.insert(spendCounter).values({
		scopeType: 'organization',
		scopeId: 'organization',
		window: 'day',
		windowStart: DAY,
		spentUsd: '4.5'
	});
	expect(await sweepRequestLog(NOW)).toBe(1);
	expect(await db.select().from(spendCounter)).toMatchObject([{ spentUsd: '4.500000000' }]);
});

it('validates the retention and needs settings.write', async () => {
	for (const bad of [0, 1.5, 3651]) {
		await expect(updateSettings(actors[0]!, { requestLogRetentionDays: bad })).rejects.toThrow(
			/1 to 3650/
		);
	}
	await updateSettings(actors[0]!, { requestLogRetentionDays: 30 });
	expect((await getSettings()).requestLogRetentionDays).toBe(30);
	await updateSettings(actors[0]!, { requestLogRetentionDays: null });
	expect((await getSettings()).requestLogRetentionDays).toBeNull();
	await expect(updateSettings(actors[1]!, { requestLogRetentionDays: 30 })).rejects.toMatchObject(
		FORBIDDEN
	);
	expect(await db.select().from(settings).where(eq(settings.id, 1))).toMatchObject([
		{ requestLogRetentionDays: null }
	]);
});
