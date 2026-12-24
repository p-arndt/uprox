import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ORGANIZATION } from '#lib/permissions.ts';
import { loadAccess, type Actor } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import {
	auditLog,
	invitation,
	project,
	role,
	roleBinding,
	team,
	user
} from '#lib/server/db/schema.ts';
import {
	acceptInvitation,
	claimOwnership,
	createInvitation,
	findInvitation,
	grantableRoles,
	hasValidInvitation,
	listInvitations,
	listMembers,
	removeBinding,
	removeMember,
	revokeInvitation,
	setBinding
} from '#lib/server/members.ts';
import { auditOf, bind, FORBIDDEN, person, seedHierarchy, type Hierarchy } from '../setup/console';

const ORG = { type: 'organization' } as const;
const origin = 'https://uprox.test';

let h: Hierarchy;
let owner: Actor;
beforeEach(async () => {
	await db.delete(invitation);
	await db.delete(roleBinding);
	await db.delete(user);
	await db.delete(project);
	await db.delete(team);
	await db.delete(auditLog);
	h = await seedHierarchy();
	owner = await person(['owner', ORGANIZATION]);
});

const bindingId = async (userId: string) =>
	(await db.select().from(roleBinding).where(eq(roleBinding.userId, userId)))[0]!.id;
const rolesOf = async (userId: string) => (await loadAccess(userId)).bindings.map((b) => b.role);

describe('claimOwnership', () => {
	it('gives the organization to exactly one of several first users', async () => {
		await db.delete(roleBinding);
		const users = await Promise.all([person(), person(), person()]);
		const won = await Promise.all(
			users.map((u) => claimOwnership({ id: u.userId, email: u.email }))
		);
		expect(won.filter(Boolean)).toHaveLength(1);
		expect(await db.select().from(roleBinding)).toHaveLength(1);
	});
});

describe('setBinding', () => {
	it('assigns, replaces and audits a role', async () => {
		const bob = await person();
		await setBinding(owner, { userId: bob.userId, role: 'viewer', scope: ORG });
		await setBinding(owner, { userId: bob.userId, role: 'admin', scope: ORG });
		expect(await rolesOf(bob.userId)).toEqual(['admin']);
		expect((await auditOf('member.role')).map((r) => r.detail)).toEqual([
			'Viewer on the whole organization',
			'Admin on the whole organization'
		]);
	});

	it('stops an admin from making anyone, or themselves, an owner', async () => {
		const admin = await person(['admin', ORGANIZATION]);
		for (const userId of [admin.userId, (await person()).userId]) {
			await expect(setBinding(admin, { userId, role: 'owner', scope: ORG })).rejects.toThrow(
				/do not hold/
			);
		}
		expect(await auditOf('member.role')).toEqual([]);
	});

	it('stops an admin from demoting or removing an owner', async () => {
		const admin = await person(['admin', ORGANIZATION]);
		await person(['owner', ORGANIZATION]);
		const target = { userId: owner.userId, role: 'viewer', scope: ORG };
		await expect(setBinding(admin, target)).rejects.toThrow(/do not hold/);
		await expect(removeBinding(admin, await bindingId(owner.userId))).rejects.toThrow(
			/do not hold/
		);
		await expect(removeMember(admin, owner.userId)).rejects.toThrow(/do not hold/);
		expect(await rolesOf(owner.userId)).toEqual(['owner']);
	});

	it('keeps a team admin inside the team', async () => {
		const lead = await person(['admin', h.scope.teamA]);
		const { userId } = await person();
		await setBinding(lead, { userId, role: 'admin', scope: { type: 'project', projectId: h.a1 } });
		for (const scope of [
			ORG,
			{ type: 'team', teamId: h.teamB } as const,
			{ type: 'project', projectId: h.b1 } as const
		]) {
			await expect(setBinding(lead, { userId, role: 'viewer', scope })).rejects.toMatchObject(
				FORBIDDEN
			);
		}
	});

	it('looks up the team of a project instead of trusting the caller', async () => {
		const lead = await person(['admin', h.scope.teamA]);
		const { userId } = await person();
		const forged = { type: 'project', projectId: h.b1, teamId: h.teamA } as const;
		await expect(setBinding(lead, { userId, role: 'viewer', scope: forged })).rejects.toMatchObject(
			FORBIDDEN
		);
	});

	it('denies developers and viewers, even for themselves', async () => {
		for (const key of ['developer', 'viewer'] as const) {
			const p = await person([key, ORGANIZATION]);
			await expect(
				setBinding(p, { userId: p.userId, role: 'admin', scope: ORG })
			).rejects.toMatchObject(FORBIDDEN);
		}
	});

	it('uses the current rights, not those from the start of the request', async () => {
		const admin = await person(['admin', ORGANIZATION]);
		await db.delete(roleBinding).where(eq(roleBinding.userId, admin.userId));
		await expect(
			setBinding(admin, { userId: owner.userId, role: 'admin', scope: ORG })
		).rejects.toMatchObject(FORBIDDEN);
	});

	it('rejects a custom role that exceeds the actor', async () => {
		await db
			.insert(role)
			.values({ key: 'ops', name: 'Ops', permissions: ['settings.write'] })
			.onConflictDoNothing();
		const admin = await person(['admin', ORGANIZATION]);
		const { userId } = await person();
		await expect(setBinding(admin, { userId, role: 'ops', scope: ORG })).rejects.toThrow(
			/do not hold/
		);
		expect((await grantableRoles(admin.access, ORGANIZATION)).map((r) => r.key)).toEqual([
			'admin',
			'developer',
			'viewer'
		]);
	});
});

describe('the last owner', () => {
	it('cannot be demoted or removed', async () => {
		const self = { userId: owner.userId, role: 'viewer', scope: ORG };
		await expect(setBinding(owner, self)).rejects.toThrow(/last owner/);
		await expect(removeBinding(owner, await bindingId(owner.userId))).rejects.toThrow(/last owner/);
		expect(await rolesOf(owner.userId)).toEqual(['owner']);
	});

	it('does not count owners of a team', async () => {
		await person(['owner', h.scope.teamA]);
		await expect(removeBinding(owner, await bindingId(owner.userId))).rejects.toThrow(/last owner/);
	});

	it('survives two owners demoting each other', async () => {
		const other = await person(['owner', ORGANIZATION]);
		const results = await Promise.allSettled([
			setBinding(owner, { userId: other.userId, role: 'viewer', scope: ORG }),
			setBinding(other, { userId: owner.userId, role: 'viewer', scope: ORG })
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		const left = [...(await rolesOf(owner.userId)), ...(await rolesOf(other.userId))];
		expect(left.sort()).toEqual(['owner', 'viewer']);
	});
});

describe('removeMember', () => {
	it('deletes the account but not oneself', async () => {
		const bob = await person(['developer', h.scope.a1]);
		await removeMember(owner, bob.userId);
		expect(await db.select().from(user).where(eq(user.id, bob.userId))).toEqual([]);
		expect(await auditOf('member.remove')).toMatchObject([{ targetName: bob.email }]);
		await expect(removeMember(owner, owner.userId)).rejects.toThrow(/yourself/);
	});

	it('needs the organization, not just the team', async () => {
		const lead = await person(['admin', h.scope.teamA]);
		const dev = await person(['developer', h.scope.a1]);
		await expect(removeMember(lead, dev.userId)).rejects.toMatchObject(FORBIDDEN);
	});
});

describe('listMembers', () => {
	it('shows a team admin only the roles in the team', async () => {
		const lead = await person(['admin', h.scope.teamA]);
		const dev = await person(['developer', h.scope.a1], ['viewer', h.scope.b1]);
		const waiting = await person();
		const seen = await listMembers(lead.access);
		expect(seen.map((m) => m.userId)).toEqual([lead.userId, dev.userId]);
		expect(seen[1]!.bindings).toMatchObject([{ roleKey: 'developer', scopeName: 'A1' }]);
		const all = await listMembers(owner.access);
		expect(all.find((m) => m.userId === waiting.userId)?.bindings).toEqual([]);
		expect(await listMembers(dev.access)).toEqual([]);
	});
});

describe('invitations', () => {
	const invite = (actor: Actor, email: string, key: string, scope: object = ORG) =>
		createInvitation(actor, { email, role: key, scope: scope as typeof ORG, origin });
	const account = (actor: Actor) => ({ id: actor.userId, email: actor.email, ip: null });

	it('carry role and scope through to the account', async () => {
		const bob = await person();
		const { id, url, emailed } = await invite(owner, bob.email.toUpperCase(), 'developer', {
			type: 'project',
			projectId: h.a1
		});
		expect(url).toBe(`${origin}/invite/${id}`);
		expect(emailed).toBe(false);
		expect(await findInvitation(id)).toMatchObject({ roleName: 'Developer', scopeName: 'A1' });
		expect(await hasValidInvitation(bob.email)).toBe(true);

		await acceptInvitation(account(bob), id);
		const { access } = { access: await loadAccess(bob.userId) };
		expect(access.bindings).toMatchObject([{ role: 'developer', scope: h.scope.a1 }]);
		await expect(acceptInvitation(account(bob), id)).rejects.toThrow(/no longer valid/);
		expect(await findInvitation(id)).toEqual({ problem: 'accepted' });
		expect(await hasValidInvitation(bob.email)).toBe(false);
	});

	it('never put the secret id into the audit log', async () => {
		const { id } = await invite(owner, 'x@example.com', 'viewer');
		expect(JSON.stringify(await auditOf('invitation.create'))).not.toContain(id);
	});

	it('only work for the invited address', async () => {
		const mallory = await person();
		const { id } = await invite(owner, 'bob@example.com', 'admin');
		await expect(acceptInvitation(account(mallory), id)).rejects.toThrow(/different email/);
		expect(await rolesOf(mallory.userId)).toEqual([]);
	});

	it('cannot grant or reveal more than the actor holds', async () => {
		const admin = await person(['admin', ORGANIZATION]);
		await expect(invite(admin, 'x@example.com', 'owner')).rejects.toThrow(/do not hold/);
		const { id } = await invite(owner, 'boss@example.com', 'owner');
		// the link would let the admin register as the invited owner
		expect(await listInvitations(admin.access)).toEqual([]);
		expect((await listInvitations(owner.access)).map((i) => i.id)).toEqual([id]);
		await expect(revokeInvitation(admin, id)).rejects.toThrow(/do not hold/);
	});

	it('die with the rights of the inviter', async () => {
		const admin = await person(['admin', ORGANIZATION]);
		const bob = await person();
		const { id } = await invite(admin, bob.email, 'admin');
		await setBinding(owner, { userId: admin.userId, role: 'viewer', scope: ORG });
		await expect(acceptInvitation(account(bob), id)).rejects.toThrow(/no longer valid/);
	});

	it('expire and can be revoked', async () => {
		const bob = await person();
		const first = await invite(owner, bob.email, 'viewer');
		await db.update(invitation).set({ expiresAt: new Date(Date.now() - 1000) });
		await expect(acceptInvitation(account(bob), first.id)).rejects.toThrow(/no longer valid/);
		expect(await hasValidInvitation(bob.email)).toBe(false);

		const second = await invite(owner, bob.email, 'viewer');
		await revokeInvitation(owner, second.id);
		expect(await findInvitation(second.id)).toEqual({ problem: 'canceled' });
		await expect(acceptInvitation(account(bob), second.id)).rejects.toThrow(/no longer valid/);
	});

	it('reject duplicates, existing roles and malformed addresses', async () => {
		await invite(owner, 'x@example.com', 'viewer');
		await expect(invite(owner, 'X@example.com', 'admin')).rejects.toThrow(/already an open/);
		await expect(invite(owner, owner.email, 'viewer')).rejects.toThrow(/already has a role/);
		await expect(invite(owner, 'a@b.c, d@e.f', 'viewer')).rejects.toThrow(/valid email/);
		expect(await findInvitation('not-a-uuid')).toEqual({ problem: 'missing' });
	});

	it('do not take a stronger role away', async () => {
		const bob = await person();
		const { id } = await invite(owner, bob.email, 'viewer');
		await bind(bob.userId, 'admin', ORGANIZATION);
		await acceptInvitation(account(bob), id);
		expect(
			await db
				.select({ key: role.key })
				.from(roleBinding)
				.innerJoin(role, eq(role.id, roleBinding.roleId))
				.where(and(eq(roleBinding.userId, bob.userId)))
		).toEqual([{ key: 'admin' }]);
	});
});
