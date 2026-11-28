import { describe, expect, it } from 'vitest';
import { can, visibilityOf, type Actor, type Capability } from '#lib/permissions.ts';

const A = 'team-a';
const B = 'team-b';
const me = 'user-me';

const team = (
	teamId: string,
	role: 'admin' | 'member',
	flags: [boolean, boolean] = [false, false]
) => ({
	teamId,
	role,
	membersCanCreateTokens: flags[0],
	membersCanManageProjects: flags[1]
});

const actors: Record<string, Actor> = {
	owner: { userId: me, role: 'owner', teams: [] },
	orgAdmin: { userId: me, role: 'admin', teams: [] },
	teamAdminA: { userId: me, role: 'member', teams: [team(A, 'admin')] },
	memberPlain: { userId: me, role: 'member', teams: [team(A, 'member')] },
	memberTokens: { userId: me, role: 'member', teams: [team(A, 'member', [true, false])] },
	memberProjects: { userId: me, role: 'member', teams: [team(A, 'member', [false, true])] },
	memberInBoth: {
		userId: me,
		role: 'member',
		teams: [team(A, 'member'), team(B, 'admin')]
	},
	stranger: { userId: me, role: 'member', teams: [team(B, 'member', [true, true])] },
	viewer: { userId: me, role: 'viewer', teams: [] },
	viewerTeamAdminA: { userId: me, role: 'viewer', teams: [team(A, 'admin')] }
};

// [actor, action, scope, expected]. A scope of undefined asks "anywhere".
type Row = [
	keyof typeof actors,
	Capability,
	{ teamId?: string | null; createdBy?: string | null }?,
	boolean?
];

const MATRIX: Row[] = [
	// org admins may do everything, even with no team at all
	['owner', 'providers:manage', undefined, true],
	['orgAdmin', 'teams:admin', { teamId: null }, true],
	['orgAdmin', 'tokens:manage', { teamId: null }, true],
	// org-only capabilities are closed to every team role
	['teamAdminA', 'providers:manage', undefined, false],
	['teamAdminA', 'settings:manage', { teamId: A }, false],
	['teamAdminA', 'teams:admin', undefined, false],
	['memberInBoth', 'members:manage', undefined, false],
	// team admins manage their own team only
	['teamAdminA', 'team:manage', { teamId: A }, true],
	['teamAdminA', 'projects:manage', { teamId: A }, true],
	['teamAdminA', 'team:manage', { teamId: B }, false],
	['teamAdminA', 'projects:manage', { teamId: B }, false],
	['teamAdminA', 'tokens:manage', { teamId: A, createdBy: 'someone-else' }, true],
	// plain members are read-only unless a team flag widens them
	['memberPlain', 'team:manage', { teamId: A }, false],
	['memberPlain', 'projects:manage', { teamId: A }, false],
	['memberPlain', 'tokens:manage', { teamId: A }, false],
	['memberTokens', 'tokens:manage', { teamId: A }, true],
	['memberTokens', 'tokens:manage', { teamId: A, createdBy: me }, true],
	['memberTokens', 'tokens:manage', { teamId: A, createdBy: 'someone-else' }, false],
	['memberTokens', 'tokens:manage', { teamId: A, createdBy: null }, false],
	['memberTokens', 'projects:manage', { teamId: A }, false],
	['memberProjects', 'projects:manage', { teamId: A }, true],
	['memberProjects', 'tokens:manage', { teamId: A }, false],
	// a flag in one team never leaks into another
	['stranger', 'projects:manage', { teamId: A }, false],
	['memberInBoth', 'projects:manage', { teamId: B }, true],
	['memberInBoth', 'projects:manage', { teamId: A }, false],
	// "anywhere" asks whether any membership grants it
	['memberTokens', 'tokens:manage', undefined, true],
	['memberPlain', 'tokens:manage', undefined, false],
	['teamAdminA', 'team:manage', undefined, true],
	// objects with no team are for Org admins only
	['teamAdminA', 'projects:manage', { teamId: null }, false],
	['stranger', 'tokens:manage', { teamId: null }, false],
	// a viewer reads everything but changes nothing on its own
	['viewer', 'providers:manage', undefined, false],
	['viewer', 'members:manage', undefined, false],
	['viewer', 'team:manage', { teamId: A }, false],
	['viewer', 'projects:manage', { teamId: A }, false],
	['viewer', 'tokens:manage', { teamId: A }, false],
	['viewer', 'tokens:manage', { teamId: null }, false],
	// ...except in the teams where it holds a team role, like any member
	['viewerTeamAdminA', 'projects:manage', { teamId: A }, true],
	['viewerTeamAdminA', 'projects:manage', { teamId: B }, false],
	['viewerTeamAdminA', 'settings:manage', undefined, false]
];

describe('can — permission matrix', () => {
	it.each(MATRIX)('%s may %s in %j → %s', (actor, action, scope, expected) => {
		expect(can(actors[actor]!, action, scope)).toBe(expected ?? true);
	});

	it('treats an unknown org role as a plain member', () => {
		const guest: Actor = { userId: me, role: 'guest', teams: [] };
		expect(can(guest, 'providers:manage')).toBe(false);
		expect(
			can({ ...guest, teams: [team(A, 'member', [true, false])] }, 'tokens:manage', {
				teamId: A
			})
		).toBe(true);
	});
});

describe('visibilityOf', () => {
	it('is null (everything) for org admins and viewers', () => {
		expect(visibilityOf(actors.owner!)).toBeNull();
		expect(visibilityOf(actors.orgAdmin!)).toBeNull();
		expect(visibilityOf(actors.viewer!)).toBeNull();
	});

	it("lists the actor's own teams and their own sandbox for everyone else", () => {
		expect(visibilityOf(actors.memberInBoth!)).toEqual({
			teamIds: [A, B],
			userId: actors.memberInBoth!.userId
		});
		expect(visibilityOf(actors.memberPlain!)).toEqual({
			teamIds: [A],
			userId: actors.memberPlain!.userId
		});
		expect(visibilityOf({ userId: me, role: 'member', teams: [] })).toEqual({
			teamIds: [],
			userId: me
		});
	});
});

describe('sandbox ownership', () => {
	const owner: Actor = { userId: me, role: 'member', teams: [] };
	const sandbox = { sandboxOwnerId: me, teamId: null };

	it('lets the owner manage tokens in the sandbox without any team flag', () => {
		expect(can(owner, 'tokens:manage', sandbox)).toBe(true);
	});

	it('gives the owner nothing else in the sandbox', () => {
		expect(can(owner, 'projects:manage', sandbox)).toBe(false);
	});

	it('keeps a sandbox away from everyone but its owner and Org admins', () => {
		const other: Actor = {
			userId: 'user-other',
			role: 'member',
			teams: [
				{ teamId: A, role: 'admin', membersCanCreateTokens: true, membersCanManageProjects: true }
			]
		};
		expect(can(other, 'tokens:manage', sandbox)).toBe(false);
		expect(can(actors.owner!, 'tokens:manage', sandbox)).toBe(true);
	});
});
