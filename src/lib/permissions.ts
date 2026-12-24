/**
 * The permission model: what exists, which roles hold it, and the one function
 * that decides. Pure and client-safe, so a page can hide a control with the same
 * rule the server enforces. Hiding is cosmetic: every server function checks
 * again (see #lib/server/access).
 */

export const PERMISSIONS = [
	'usage.read',
	'requests.read',
	'tokens.read',
	'tokens.write.own',
	'tokens.write.any',
	'projects.write',
	'limits.write',
	'members.write',
	'connections.write',
	'prices.write',
	'teams.write',
	'settings.write'
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Act on things every team shares, so only an organization-wide binding grants them. */
export const ORGANIZATION_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
	'connections.write',
	'prices.write',
	'teams.write',
	'settings.write'
]);

export type RoleKey = 'owner' | 'admin' | 'developer' | 'viewer';

export interface BuiltInRole {
	key: RoleKey;
	name: string;
	description: string;
	permissions: readonly Permission[];
}

const VIEWER: readonly Permission[] = ['usage.read', 'requests.read', 'tokens.read'];

/** Strongest first. Mirrored into the `role` table on every start. */
export const BUILT_IN_ROLES: readonly BuiltInRole[] = [
	{
		key: 'owner',
		name: 'Owner',
		description: 'Everything, including settings',
		permissions: PERMISSIONS
	},
	{
		key: 'admin',
		name: 'Admin',
		description: 'Everything except settings',
		permissions: PERMISSIONS.filter((p) => p !== 'settings.write')
	},
	{
		key: 'developer',
		name: 'Developer',
		description: 'Sees usage and manages their own tokens',
		permissions: [...VIEWER, 'tokens.write.own']
	},
	{
		key: 'viewer',
		name: 'Viewer',
		description: 'Sees usage, requests and tokens',
		permissions: VIEWER
	}
];

export type Scope =
	| { type: 'organization' }
	| { type: 'team'; teamId: string }
	| { type: 'project'; projectId: string; teamId: string };

export const ORGANIZATION: Scope = { type: 'organization' };

/** A role held on a scope, with the role's permissions already resolved. */
export interface Binding {
	/** a {@link RoleKey} or the key of a custom role */
	role: string;
	/** as stored; entries outside the catalogue grant nothing */
	permissions: readonly string[];
	scope: Scope;
}

export function isPermission(value: string): value is Permission {
	return (PERMISSIONS as readonly string[]).includes(value);
}

/** The permissions of a built-in role; none for an unknown key. */
export function rolePermissions(key: string): readonly Permission[] {
	return BUILT_IN_ROLES.find((r) => r.key === key)?.permissions ?? [];
}

/** Whether a binding on `outer` reaches `inner`. */
function covers(outer: Scope, inner: Scope): boolean {
	switch (outer.type) {
		case 'organization':
			return true;
		case 'team':
			return inner.type !== 'organization' && inner.teamId === outer.teamId;
		case 'project':
			return inner.type === 'project' && inner.projectId === outer.projectId;
		default:
			return false;
	}
}

/** What a role's permission list really grants when it is bound to `scope`. */
export function effectivePermissions(
	permissions: readonly string[],
	scope: Pick<Scope, 'type'>
): Permission[] {
	return permissions
		.filter(isPermission)
		.filter((p) => scope.type === 'organization' || !ORGANIZATION_PERMISSIONS.has(p));
}

/**
 * Whether the bindings allow `permission` on `scope`. Rights only add up; with no
 * matching binding the answer is no.
 */
export function can(
	bindings: readonly Binding[],
	permission: Permission,
	scope: Scope = ORGANIZATION
): boolean {
	return bindings.some(
		(b) =>
			covers(b.scope, scope) && effectivePermissions(b.permissions, b.scope).includes(permission)
	);
}
