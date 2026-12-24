/**
 * What a database needs before the console can use it. hooks.server.ts runs this
 * under the migration lock, so replicas starting together do not race.
 */
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { BUILT_IN_ROLES } from '#lib/permissions.ts';
import { db, type Executor } from '#lib/server/db/index.ts';
import { project, role, settings, team } from '#lib/server/db/schema.ts';

export const MIGRATIONS_FOLDER = 'drizzle';

const DEFAULT_NAME = 'Default';

/**
 * Refuses a database of uprox 0.x. The migrator would skip the baseline or fail
 * halfway, depending on what it finds. v1 imports from it into a new database
 * instead (see legacy-import).
 */
export async function refuseLegacyDatabase(
	executor: Pick<Executor, 'execute'> = db,
	migrationsFolder = MIGRATIONS_FOLDER
): Promise<void> {
	const baseline = readMigrationFiles({ migrationsFolder })[0];
	if (!baseline) throw new Error(`No migrations found in "${migrationsFolder}"`);
	const [table] = await executor.execute<{ found: boolean }>(
		sql`select to_regclass('drizzle.__drizzle_migrations') is not null as found`
	);
	if (!table?.found) return;
	const [legacy] = await executor.execute<{ found: boolean }>(
		sql`select exists(select 1 from drizzle.__drizzle_migrations where created_at < ${baseline.folderMillis}) as found`
	);
	if (legacy?.found) {
		throw new Error(
			'This database belongs to uprox 0.x. uprox 1 cannot migrate it. ' +
				'Set POSTGRES_DB to a new, empty database. To take over the configuration, set IMPORT_POSTGRES_DB to this one; it stays untouched.'
		);
	}
}

/** Everything a new installation starts with. Safe to run on every start. */
export async function seedConfiguration(): Promise<void> {
	await db.transaction(async (tx) => {
		for (const { key, name, description, permissions } of BUILT_IN_ROLES) {
			const values = { name, description, permissions: [...permissions], builtIn: true };
			await tx
				.insert(role)
				.values({ key, ...values })
				.onConflictDoUpdate({ target: role.key, set: values });
		}
		await tx.insert(settings).values({ id: 1 }).onConflictDoNothing();
		// deleted teams count: an organization that renamed or replaced "Default"
		// must not get it back
		const [existing] = await tx.select({ id: team.id }).from(team).limit(1);
		if (existing) return;
		const [created] = await tx
			.insert(team)
			.values({ name: DEFAULT_NAME, slug: 'default' })
			.returning({ id: team.id });
		if (!created) throw new Error('Team insert returned no row');
		await tx.insert(project).values({ teamId: created.id, name: DEFAULT_NAME, slug: 'default' });
	});
}
