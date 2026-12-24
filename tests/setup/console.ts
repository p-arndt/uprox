/** People, roles and projects for the db tests of the console's modules. */
import { eq } from 'drizzle-orm';
import type { RoleKey, Scope } from '#lib/permissions.ts';
import { loadAccess, type Actor } from '#lib/server/access.ts';
import { seedConfiguration } from '#lib/server/bootstrap.ts';
import { db } from '#lib/server/db/index.ts';
import { auditLog, project, role, roleBinding, team, user } from '#lib/server/db/schema.ts';

let counter = 0;

export interface Hierarchy {
	teamA: string;
	teamB: string;
	/** a1 and a2 belong to team A, b1 to team B */
	a1: string;
	a2: string;
	b1: string;
	scope: Record<'teamA' | 'teamB' | 'a1' | 'a2' | 'b1', Scope>;
}

/** The seeded roles plus two teams with projects. */
export async function seedHierarchy(): Promise<Hierarchy> {
	await seedConfiguration();
	const [a, b] = await db
		.insert(team)
		.values([
			{ name: 'A', slug: 'a' },
			{ name: 'B', slug: 'b' }
		])
		.returning();
	const [a1, a2, b1] = await db
		.insert(project)
		.values([
			{ teamId: a!.id, name: 'A1', slug: 'a1' },
			{ teamId: a!.id, name: 'A2', slug: 'a2' },
			{ teamId: b!.id, name: 'B1', slug: 'b1' }
		])
		.returning();
	const inProject = (p: { id: string; teamId: string }): Scope => ({
		type: 'project',
		projectId: p.id,
		teamId: p.teamId
	});
	return {
		teamA: a!.id,
		teamB: b!.id,
		a1: a1!.id,
		a2: a2!.id,
		b1: b1!.id,
		scope: {
			teamA: { type: 'team', teamId: a!.id },
			teamB: { type: 'team', teamId: b!.id },
			a1: inProject(a1!),
			a2: inProject(a2!),
			b1: inProject(b1!)
		}
	};
}

export async function bind(userId: string, key: string, scope: Scope): Promise<void> {
	const [row] = await db.select().from(role).where(eq(role.key, key));
	await db.insert(roleBinding).values({
		userId,
		roleId: row!.id,
		scopeType: scope.type,
		teamId: scope.type === 'team' ? scope.teamId : null,
		projectId: scope.type === 'project' ? scope.projectId : null
	});
}

/** A user with the given roles, as the actor of a request made now. */
export async function person(...roles: [RoleKey, Scope][]): Promise<Actor> {
	const email = `user${++counter}@example.com`;
	const [row] = await db
		.insert(user)
		// Lists sort by creation time, which ties when two rows are made in one millisecond.
		.values({ name: `User ${counter}`, email, createdAt: new Date(Date.now() + counter) })
		.returning();
	for (const [key, scope] of roles) await bind(row!.id, key, scope);
	return { userId: row!.id, email, ip: '192.0.2.1', access: await loadAccess(row!.id) };
}

export const auditOf = (action: string) =>
	db.select().from(auditLog).where(eq(auditLog.action, action));

export const FORBIDDEN = { status: 403 };
