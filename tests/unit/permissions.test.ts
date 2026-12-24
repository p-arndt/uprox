import { describe, expect, it } from 'vitest';
import {
	BUILT_IN_ROLES,
	can,
	effectivePermissions,
	ORGANIZATION,
	ORGANIZATION_PERMISSIONS,
	PERMISSIONS,
	rolePermissions,
	type Binding,
	type Permission,
	type Scope
} from '#lib/permissions.ts';

const teamA: Scope = { type: 'team', teamId: 'a' };
const a1: Scope = { type: 'project', projectId: 'a1', teamId: 'a' };
const a2: Scope = { type: 'project', projectId: 'a2', teamId: 'a' };
const teamB: Scope = { type: 'team', teamId: 'b' };
const b1: Scope = { type: 'project', projectId: 'b1', teamId: 'b' };

const bind = (role: string, scope: Scope): Binding => ({
	role,
	permissions: rolePermissions(role),
	scope
});

describe('built-in roles', () => {
	it('match the table in the specification', () => {
		const viewer = ['usage.read', 'requests.read', 'tokens.read'];
		const byKey = Object.fromEntries(BUILT_IN_ROLES.map((r) => [r.key, [...r.permissions]]));
		expect(byKey.owner).toEqual([...PERMISSIONS]);
		expect(byKey.admin).toEqual(PERMISSIONS.filter((p) => p !== 'settings.write'));
		expect(byKey.developer).toEqual([...viewer, 'tokens.write.own']);
		expect(byKey.viewer).toEqual(viewer);
	});
});

describe('can', () => {
	it('denies without a binding', () => {
		for (const p of PERMISSIONS) expect(can([], p, a1)).toBe(false);
	});

	it('reaches downwards only', () => {
		const team = [bind('viewer', teamA)];
		expect(can(team, 'usage.read', teamA)).toBe(true);
		expect(can(team, 'usage.read', a1)).toBe(true);
		expect(can(team, 'usage.read', b1)).toBe(false);
		expect(can(team, 'usage.read', teamB)).toBe(false);
		expect(can(team, 'usage.read', ORGANIZATION)).toBe(false);

		const project = [bind('viewer', a1)];
		expect(can(project, 'usage.read', a1)).toBe(true);
		expect(can(project, 'usage.read', a2)).toBe(false);
		expect(can(project, 'usage.read', teamA)).toBe(false);
	});

	it('counts organization-only permissions in organization bindings alone', () => {
		for (const p of ORGANIZATION_PERMISSIONS) {
			expect(can([bind('owner', teamA)], p, teamA)).toBe(false);
			expect(can([bind('owner', a1)], p, a1)).toBe(false);
			expect(can([bind('owner', ORGANIZATION)], p)).toBe(true);
			expect(can([bind('owner', ORGANIZATION)], p, a1)).toBe(true);
		}
	});

	it('adds up bindings', () => {
		const both = [bind('viewer', ORGANIZATION), bind('admin', teamA)];
		expect(can(both, 'projects.write', a1)).toBe(true);
		expect(can(both, 'projects.write', b1)).toBe(false);
		expect(can(both, 'usage.read', b1)).toBe(true);
	});

	it('grants nothing for unknown roles, permissions and scopes', () => {
		expect(rolePermissions('superuser')).toEqual([]);
		expect(rolePermissions('constructor')).toEqual([]);
		const odd: Binding = { role: 'x', permissions: ['*', 'root'], scope: ORGANIZATION };
		expect(can([odd], 'root' as Permission)).toBe(false);
		expect(can([odd], 'usage.read')).toBe(false);
		const bad = { ...bind('owner', ORGANIZATION), scope: { type: 'galaxy' } as unknown as Scope };
		expect(can([bad], 'usage.read', a1)).toBe(false);
	});

	it('honours the permissions of a custom role', () => {
		const billing: Binding = { role: 'billing', permissions: ['limits.write'], scope: teamA };
		expect(can([billing], 'limits.write', a1)).toBe(true);
		expect(can([billing], 'usage.read', a1)).toBe(false);
	});
});

describe('effectivePermissions', () => {
	it('drops what a scope cannot hold', () => {
		expect(effectivePermissions(['teams.write', 'limits.write', 'nope'], teamA)).toEqual([
			'limits.write'
		]);
	});
});
