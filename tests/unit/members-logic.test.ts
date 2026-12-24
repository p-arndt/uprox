import { describe, expect, it } from 'vitest';
import { abilityRows, gainedAbilities } from '$lib/features/members/abilities';
import { accessRows, candidates } from '$lib/features/members/access-rows';
import { lastOwnerId, parseMemberFilter, visibleMembers } from '$lib/features/members/member-list';
import { parsePlace, placeValue } from '$lib/features/members/places';
import { preferredRole, roleHint } from '$lib/features/members/role-choice';
import { roleSummaries } from '$lib/features/members/role-summary';
import { BUILT_IN_ROLES, rolePermissions, type Scope } from '$lib/permissions';
import type { MemberView, RoleView } from '$lib/server/members';

const ORG: Scope = { type: 'organization' };
const TEAM: Scope = { type: 'team', teamId: 't1' };
const PROJECT: Scope = { type: 'project', projectId: 'p1', teamId: 't1' };
const OTHER: Scope = { type: 'project', projectId: 'p2', teamId: 't2' };

function member(name: string, ...roles: [string, Scope][]): MemberView {
	return {
		userId: name,
		name,
		email: `${name.toLowerCase()}@example.com`,
		createdAt: new Date(0),
		bindings: roles.map(([roleKey, scope], i) => ({ id: `${name}${i}`, roleKey, scope }))
	} as unknown as MemberView;
}

describe('places', () => {
	it('survive the way through a form', () => {
		expect(parsePlace(placeValue(ORG))).toEqual(ORG);
		expect(parsePlace(placeValue(PROJECT))).toEqual({ type: 'project', projectId: 'p1' });
	});

	it.each([null, '', 'team:', 'team', 'user:1', 'team:a:b'])('refuse %j', (value) => {
		expect(parsePlace(value)).toBeNull();
	});
});

describe('access to a project', () => {
	const people = [
		member('Olga', ['owner', ORG]),
		member('Tim', ['admin', TEAM]),
		member('Pia', ['viewer', PROJECT]),
		member('Ulf', ['admin', OTHER])
	];

	it('lists own roles before inherited ones and leaves out other projects', () => {
		const rows = accessRows(PROJECT, people);
		expect(rows.map((r) => [r.member.name, r.here])).toEqual([
			['Pia', true],
			['Tim', false],
			['Olga', false]
		]);
	});

	it('does not count a project role as access to its team', () => {
		expect(accessRows(TEAM, people).map((r) => r.member.name)).toEqual(['Tim', 'Olga']);
	});

	it('lets someone with an inherited role get their own', () => {
		expect(candidates(PROJECT, people).map((m) => m.name)).toEqual(['Olga', 'Tim', 'Ulf']);
	});
});

describe('member list', () => {
	it('finds the last owner only while there is exactly one on the organization', () => {
		const olga = member('Olga', ['owner', ORG]);
		expect(lastOwnerId([olga, member('Tim', ['owner', TEAM])])).toBe('Olga');
		expect(lastOwnerId([olga, member('Ida', ['owner', ORG])])).toBeNull();
	});

	it('filters by what the address says', () => {
		const people = [member('Nora'), member('Olga', ['owner', ORG])];
		const names = (query: string) =>
			visibleMembers(people, parseMemberFilter(new URLSearchParams(query))).map((m) => m.name);
		expect(names('access=none')).toEqual(['Nora']);
		expect(names('role=owner')).toEqual(['Olga']);
		expect(names('q=OLGA@')).toEqual(['Olga']);
		expect(names('dir=desc&sort=nonsense')).toEqual(['Olga', 'Nora']);
	});
});

describe('abilities', () => {
	const named = (role: string, scope: Scope, where: string) => ({
		role,
		roleName: role,
		permissions: rolePermissions(role),
		scope,
		where
	});

	it('do not promise a team admin what only counts on the organization', () => {
		const rows = abilityRows([named('admin', TEAM, 'team Core')], true);
		const where = (p: string) => rows.find((r) => r.permission === p)?.where;
		expect(where('members.write')).toBe('Team Core');
		expect(where('connections.write')).toBeNull();
	});

	it('name only the organization role when both grant it', () => {
		const rows = abilityRows(
			[named('viewer', PROJECT, 'project Search'), named('developer', ORG, 'whole organization')],
			true
		);
		expect(rows[0]).toMatchObject({ where: 'Everywhere', through: ['developer'] });
	});

	it('gain nothing from a weaker role', () => {
		const admin = { permissions: rolePermissions('admin') };
		const viewer = { permissions: rolePermissions('viewer') };
		expect(gainedAbilities(viewer, admin, ORG, true)).toEqual([]);
		expect(gainedAbilities(admin, viewer, ORG, true)).toContain('Manage members');
	});
});

describe('roles', () => {
	it('are described by what each adds, without teams while there is one', () => {
		const roles = BUILT_IN_ROLES.map((r) => ({ ...r })) as unknown as RoleView[];
		const summaries = roleSummaries(roles, false);
		expect(summaries.map((r) => r.includes)).toEqual([null, 'Viewer', 'Developer', 'Admin']);
		expect(JSON.stringify(summaries)).not.toMatch(/team/i);
	});

	it('fall back to one that is offered', () => {
		expect(preferredRole([{ key: 'admin' }, { key: 'viewer' }], 'owner')).toBe('viewer');
	});

	it('warn about the limits of an admin below the organization', () => {
		expect(roleHint('admin', 'team', true)).toContain("can't manage");
		expect(roleHint('admin', 'project', false)).not.toMatch(/team/);
		expect(roleHint('admin', 'organization', true)).toBeNull();
	});
});
