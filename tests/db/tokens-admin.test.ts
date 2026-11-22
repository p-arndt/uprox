import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { machineToken, user } from '#lib/server/db/schema.ts';
import { encrypt } from '#lib/server/crypto.ts';
import { createProject } from '#lib/server/projects.ts';
import {
	revealToken,
	revokeToken,
	rotateToken,
	TokenRotateError,
	updateToken
} from '#lib/server/tokens-admin.ts';
import { issueToken, resolveToken } from '#lib/server/tokens.ts';
import { defaultEnvironment, defaultTeamId, ORG_ADMIN } from './fixtures.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
let seq = 0;

async function insertToken(opts: { expiresAt?: Date; recopyable?: boolean } = {}) {
	seq++;
	const svc = await createProject({ teamId: await defaultTeamId(), name: `svc-${seq}` });
	const [token] = await db
		.insert(machineToken)
		.values({
			projectId: svc!.id,
			environmentId: defaultEnvironment(svc!.id),
			name: `token-${seq}`,
			display: `uprox_live_${seq}…`,
			hashedToken: `hash-${seq}`,
			encryptedToken: opts.recopyable ? encrypt(`uprox_live_secret_${seq}`) : null,
			expiresAt: opts.expiresAt ?? null
		})
		.returning();
	return token!;
}

async function storedRow(id: string) {
	const [row] = await db.select().from(machineToken).where(eq(machineToken.id, id));
	return row!;
}

describe('updateToken expiry and re-copy (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from machine_token`);
		await db.execute(sql`delete from project`);
	});

	it('sets, moves and clears the expiry', async () => {
		const token = await insertToken();
		const in30 = new Date(Date.now() + 30 * DAY_MS);

		await updateToken(ORG_ADMIN, token.id, { expiresAt: in30 });
		expect((await storedRow(token.id)).expiresAt?.getTime()).toBe(in30.getTime());

		await updateToken(ORG_ADMIN, token.id, { expiresAt: null });
		expect((await storedRow(token.id)).expiresAt).toBeNull();
	});

	it('leaves the expiry alone when the patch omits it', async () => {
		const in90 = new Date(Date.now() + 90 * DAY_MS);
		const token = await insertToken({ expiresAt: in90 });

		await updateToken(ORG_ADMIN, token.id, { name: 'renamed' });

		expect((await storedRow(token.id)).expiresAt?.getTime()).toBe(in90.getTime());
	});

	it('can revive an expired token with a new future expiry', async () => {
		const token = await insertToken({ expiresAt: new Date(Date.now() - DAY_MS) });
		const in30 = new Date(Date.now() + 30 * DAY_MS);

		expect(await updateToken(ORG_ADMIN, token.id, { expiresAt: in30 })).not.toBeNull();
	});

	it('refuses an expiry in the past', async () => {
		const token = await insertToken();

		await expect(
			updateToken(ORG_ADMIN, token.id, { expiresAt: new Date(Date.now() - DAY_MS) })
		).rejects.toThrow('Expiry must be in the future');
		expect((await storedRow(token.id)).expiresAt).toBeNull();
	});

	it('switching re-copy off drops the stored secret for good', async () => {
		const token = await insertToken({ recopyable: true });
		expect(await revealToken(ORG_ADMIN, token.id)).not.toBeNull();

		await updateToken(ORG_ADMIN, token.id, { recopyable: false });

		expect((await storedRow(token.id)).encryptedToken).toBeNull();
		expect(await revealToken(ORG_ADMIN, token.id)).toBeNull();
	});

	it('keeps the stored secret when the patch does not mention re-copy', async () => {
		const token = await insertToken({ recopyable: true });

		await updateToken(ORG_ADMIN, token.id, { name: 'renamed' });

		expect((await storedRow(token.id)).encryptedToken).not.toBeNull();
	});

	it('does not touch revoked tokens', async () => {
		const token = await insertToken({ recopyable: true });
		await revokeToken(ORG_ADMIN, token.id);

		const result = await updateToken(ORG_ADMIN, token.id, {
			recopyable: false,
			expiresAt: new Date(Date.now() + DAY_MS)
		});

		expect(result).toBeNull();
		const row = await storedRow(token.id);
		expect(row.encryptedToken).not.toBeNull();
		expect(row.expiresAt).toBeNull();
	});
});

describe('revealToken (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from machine_token`);
	});

	it('refuses to reveal the stored secret of a revoked token', async () => {
		const token = await insertToken({ recopyable: true });
		await revokeToken(ORG_ADMIN, token.id);

		expect(await revealToken(ORG_ADMIN, token.id)).toBeNull();
	});
});

describe('rotateToken (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from machine_token`);
		await db.execute(sql`delete from project`);
		// rotations record the actor as creator, so the actor must be a real user row
		await db
			.insert(user)
			.values({ id: ORG_ADMIN.userId, name: 'Admin', email: 'admin@example.com' })
			.onConflictDoNothing();
	});

	/** A token whose plaintext the test knows, so it can be presented to the gateway. */
	async function issuedToken(recopyable = false) {
		const issued = issueToken();
		seq++;
		const svc = await createProject({ teamId: await defaultTeamId(), name: `rot-${seq}` });
		const [token] = await db
			.insert(machineToken)
			.values({
				projectId: svc!.id,
				environmentId: defaultEnvironment(svc!.id),
				name: `rotating-${seq}`,
				display: issued.display,
				hashedToken: issued.hashedToken,
				encryptedToken: recopyable ? encrypt(issued.plaintext) : null
			})
			.returning();
		return { token: token!, plaintext: issued.plaintext };
	}

	it('issues a working replacement and keeps the old token until the overlap ends', async () => {
		const old = await issuedToken();
		const { token, plaintext, previous } = await rotateToken(ORG_ADMIN, old.token.id, 3600);

		expect(await resolveToken(plaintext)).toMatchObject({ tokenId: token.id });
		expect(await resolveToken(old.plaintext)).not.toBeNull();
		expect(previous.revokedAt).toBeNull();
		const expiry = (await storedRow(old.token.id)).expiresAt!.getTime();
		expect(Math.abs(expiry - (Date.now() + 3600 * 1000))).toBeLessThan(60_000);
	});

	it('revokes the old token at once with no overlap, and copies the grant onto the new one', async () => {
		const old = await issuedToken(true);
		await updateToken(ORG_ADMIN, old.token.id, {
			scopes: ['chat', 'embeddings'],
			allowedModels: ['gpt-*'],
			rateLimitPerMinute: 7,
			expiresAt: new Date(Date.now() + 30 * DAY_MS)
		});

		const { token, plaintext } = await rotateToken(ORG_ADMIN, old.token.id, 0);

		expect(await resolveToken(old.plaintext)).toBeNull();
		expect(await resolveToken(plaintext)).not.toBeNull();
		expect((await storedRow(old.token.id)).revokedAt).not.toBeNull();
		const next = await storedRow(token.id);
		expect(next).toMatchObject({
			name: old.token.name,
			environmentId: old.token.environmentId,
			scopes: ['chat', 'embeddings'],
			allowedModels: ['gpt-*'],
			rateLimitPerMinute: 7
		});
		expect(next.expiresAt?.getTime()).toBe((await storedRow(old.token.id)).expiresAt?.getTime());
		expect(next.encryptedToken).not.toBeNull();
	});

	it('refuses an actor who cannot manage tokens in the token team', async () => {
		const old = await issuedToken();
		const member = {
			userId: '00000000-0000-0000-0000-00000000000b',
			role: 'member',
			teams: [
				{
					teamId: await defaultTeamId(),
					role: 'member' as const,
					membersCanCreateTokens: false,
					membersCanManageProjects: false
				}
			]
		};

		await expect(rotateToken(member, old.token.id, 0)).rejects.toMatchObject({
			reason: 'forbidden'
		});
		await expect(rotateToken(member, old.token.id, 0)).rejects.toBeInstanceOf(TokenRotateError);
		expect(await resolveToken(old.plaintext)).not.toBeNull();
	});
});
