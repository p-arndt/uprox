/** Rows for the db tests of the modules that read the request log. */
import { db } from '#lib/server/db/index.ts';
import { project, team, token, user, requestLog } from '#lib/server/db/schema.ts';
import { Access, type Actor } from '#lib/server/access.ts';

export async function createTeam(name: string) {
	const [row] = await db
		.insert(team)
		.values({ name, slug: `${name}-${crypto.randomUUID()}` })
		.returning();
	return row!;
}

export async function createProject(teamId: string, name: string) {
	const [row] = await db
		.insert(project)
		.values({ teamId, name, slug: `${name}-${crypto.randomUUID()}` })
		.returning();
	return row!;
}

export async function createToken(projectId: string, name: string) {
	const [row] = await db
		.insert(token)
		.values({
			projectId,
			name,
			display: `uprox_live_${name}…`,
			hashedToken: `hash-${crypto.randomUUID()}`
		})
		.returning();
	return row!;
}

export type Owner = { teamId: string; projectId: string; tokenId: string };

/** A team with one project and one token, the usual origin of a request. */
export async function createOwner(name: string): Promise<Owner> {
	const t = await createTeam(`${name}-team`);
	const p = await createProject(t.id, `${name}-project`);
	const k = await createToken(p.id, `${name}-token`);
	return { teamId: t.id, projectId: p.id, tokenId: k.id };
}

export function request(
	owner: Owner,
	extra: Partial<typeof requestLog.$inferInsert> = {}
): typeof requestLog.$inferInsert {
	return {
		requestId: crypto.randomUUID(),
		endpoint: 'generate',
		route: '/v1/responses',
		environment: 'production',
		status: 'ok',
		statusCode: 200,
		latencyMs: 100,
		...owner,
		...extra
	};
}

/** A signed-in user holding `permissions` on the whole organization. */
export async function createActor(permissions: string[]): Promise<Actor> {
	const userId = crypto.randomUUID();
	const email = `${userId}@example.test`;
	await db.insert(user).values({ id: userId, name: 'Test', email });
	const access = new Access(userId, [
		{ role: 'custom', permissions, scope: { type: 'organization' } }
	]);
	return { userId, email, ip: null, access };
}
