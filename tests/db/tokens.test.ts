import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { ORGANIZATION } from '#lib/permissions.ts';
import type { Actor } from '#lib/server/access.ts';
import { sha256 } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { token } from '#lib/server/db/schema.ts';
import { deleteProject } from '#lib/server/projects.ts';
import {
	createToken,
	getToken,
	listTokens,
	revealToken,
	revokeToken,
	revokeTokens,
	rotateToken,
	updateToken,
	updateTokens
} from '#lib/server/tokens.ts';
import { auditOf, FORBIDDEN, person, seedHierarchy, type Hierarchy } from '../setup/console';

let h: Hierarchy;
let admin: Actor;
let dev: Actor;
let colleague: Actor;
beforeAll(async () => {
	h = await seedHierarchy();
	admin = await person(['admin', h.scope.teamA]);
	dev = await person(['developer', h.scope.a1]);
	colleague = await person(['developer', h.scope.a1]);
});

const row = async (id: string) => (await db.select().from(token).where(eq(token.id, id)))[0]!;

describe('createToken', () => {
	it('stores the hash only and audits without the secret', async () => {
		const { id, plaintext } = await createToken(dev, { name: 'bot' });
		expect(await row(id)).toMatchObject({
			// the one project the developer can write to
			projectId: h.a1,
			hashedToken: sha256(plaintext),
			encryptedToken: null,
			environment: 'production',
			createdByUserId: dev.userId
		});
		const entries = await auditOf('token.create');
		expect(entries).toMatchObject([
			{ actorEmail: dev.email, targetId: id, teamId: h.teamA, projectId: h.a1, ip: '192.0.2.1' }
		]);
		expect(JSON.stringify(entries)).not.toContain(plaintext);
	});

	it('asks for the project when there are several', async () => {
		await expect(createToken(admin, { name: 'x' })).rejects.toThrow(/Choose a project/);
	});

	it('is denied elsewhere and to viewers', async () => {
		const viewer = await person(['viewer', ORGANIZATION]);
		await expect(createToken(viewer, { name: 'x' })).rejects.toMatchObject(FORBIDDEN);
		await expect(createToken(dev, { name: 'x', projectId: h.a2 })).rejects.toMatchObject(FORBIDDEN);
	});

	it('lets nobody set limits without limits.write, and leaves nothing behind', async () => {
		const before = (await db.select().from(token)).length;
		await expect(
			createToken(dev, { name: 'x', limits: { dailyBudgetUsd: 5 } })
		).rejects.toMatchObject(FORBIDDEN);
		expect(await db.select().from(token)).toHaveLength(before);
		// blank limit fields of a form are no limits
		await createToken(dev, { name: 'blank', limits: { dailyBudgetUsd: null } });
	});

	it('validates its input', async () => {
		const make = (extra: object) => createToken(dev, { name: 'x', ...extra });
		await expect(make({ name: ' ' })).rejects.toThrow(/Name is required/);
		await expect(make({ endpoints: ['chat'] })).rejects.toThrow(/Endpoints/);
		await expect(make({ expiresAt: new Date(0) })).rejects.toThrow(/future/);
		await expect(make({ expiresAt: new Date(NaN) })).rejects.toThrow(/future/);
		await expect(make({ environment: '<b>' })).rejects.toThrow(/Environment/);
		await expect(make({ projectId: 'nope' })).rejects.toThrow(/Project not found/);
	});
});

describe('own and foreign tokens', () => {
	it('lets a developer change only their own', async () => {
		const mine = await createToken(dev, { name: 'mine', recopyable: true });
		await updateToken(dev, mine.id, { name: 'renamed', endpoints: ['models', 'generate'] });
		expect(await row(mine.id)).toMatchObject({
			name: 'renamed',
			endpoints: ['generate', 'models']
		});
		for (const attempt of [
			() => updateToken(colleague, mine.id, { name: 'stolen' }),
			() => rotateToken(colleague, mine.id),
			() => revealToken(colleague, mine.id),
			() => revokeToken(colleague, mine.id)
		]) {
			await expect(attempt()).rejects.toMatchObject(FORBIDDEN);
		}
		await revokeToken(admin, mine.id);
		expect((await row(mine.id)).revokedAt).not.toBeNull();
	});

	it('does not let the owner of a token lift its limits', async () => {
		const { id } = await createToken(dev, { name: 'capped' });
		await updateToken(admin, id, { limits: { monthlyBudgetUsd: 10, requestsPerMinute: 5 } });
		await expect(
			updateToken(dev, id, { limits: { monthlyBudgetUsd: null } })
		).rejects.toMatchObject(FORBIDDEN);
		// resubmitting the same values changes nothing and is fine
		await updateToken(dev, id, { name: 'capped 2', limits: { monthlyBudgetUsd: 10 } });
		expect((await getToken(dev.access, id))?.limits).toMatchObject({
			monthlyBudgetUsd: 10,
			requestsPerMinute: 5
		});
	});

	it('moves a token only where its creator could write', async () => {
		const { id } = await createToken(dev, { name: 'mover' });
		await expect(updateToken(dev, id, { projectId: h.a2 })).rejects.toMatchObject(FORBIDDEN);
		await expect(updateToken(admin, id, { projectId: h.b1 })).rejects.toMatchObject(FORBIDDEN);
		await updateToken(admin, id, { projectId: h.a2 });
		expect(await getToken(dev.access, id)).toBeNull();
	});
});

describe('secrets', () => {
	it('never leave through reads', async () => {
		const { id, plaintext } = await createToken(dev, { name: 'secret', recopyable: true });
		const stored = await row(id);
		const seen = JSON.stringify([await listTokens(admin.access), await getToken(dev.access, id)]);
		for (const secret of [plaintext, stored.hashedToken, stored.encryptedToken!]) {
			expect(seen).not.toContain(secret);
		}
		expect(await getToken(dev.access, id)).toMatchObject({ recopyable: true, writable: true });
	});

	it('can be revealed only when kept, and every reveal is audited', async () => {
		const kept = await createToken(dev, { name: 'kept', recopyable: true });
		const hashed = await createToken(dev, { name: 'hashed' });
		expect((await revealToken(dev, kept.id)).plaintext).toBe(kept.plaintext);
		expect((await auditOf('token.reveal')).map((e) => e.targetId)).toEqual([kept.id]);
		await expect(revealToken(dev, hashed.id)).rejects.toThrow(/cannot be shown/);
		await updateToken(dev, kept.id, { recopyable: false });
		await expect(revealToken(dev, kept.id)).rejects.toThrow(/cannot be shown/);
	});

	it('change on rotation while limits stay', async () => {
		const old = await createToken(admin, {
			name: 'rotating',
			projectId: h.a1,
			recopyable: true,
			limits: { requestsPerMinute: 7 }
		});
		const next = await rotateToken(admin, old.id);
		expect(next.plaintext).not.toBe(old.plaintext);
		expect(await row(old.id)).toMatchObject({
			hashedToken: sha256(next.plaintext),
			requestsPerMinute: 7
		});
		expect((await revealToken(admin, old.id)).plaintext).toBe(next.plaintext);
	});

	it('are gone once revoked', async () => {
		const { id } = await createToken(dev, { name: 'dead', recopyable: true });
		await revokeToken(dev, id);
		await revokeToken(dev, id);
		expect((await auditOf('token.revoke')).filter((e) => e.targetId === id)).toHaveLength(1);
		for (const attempt of [
			() => revealToken(dev, id),
			() => rotateToken(dev, id),
			() => updateToken(dev, id, { name: 'back' })
		]) {
			await expect(attempt()).rejects.toThrow(/revoked/);
		}
		expect((await row(id)).encryptedToken).toBeNull();
	});
});

describe('bulk', () => {
	it('is all or nothing', async () => {
		const mine = await createToken(dev, { name: 'b1' });
		const other = await createToken(colleague, { name: 'b2' });
		const ids = [mine.id, other.id];
		await expect(revokeTokens(dev, ids)).rejects.toMatchObject(FORBIDDEN);
		expect((await row(mine.id)).revokedAt).toBeNull();
		await updateTokens(admin, ids, { limits: { dailyBudgetUsd: 1 } });
		expect(await revokeTokens(admin, ids)).toBe(2);
		await expect(revokeTokens(admin, [])).rejects.toThrow(/at least one/);
	});
});

it('deleting a project revokes its tokens and keeps them readable', async () => {
	const { id } = await createToken(admin, { name: 'orphan', projectId: h.a2 });
	await deleteProject(admin, h.a2);
	expect(await getToken(admin.access, id)).toMatchObject({ status: 'revoked', writable: false });
	expect((await listTokens(admin.access)).some((t) => t.id === id)).toBe(false);
	await expect(createToken(admin, { name: 'x', projectId: h.a2 })).rejects.toThrow(/not found/);
});
