/**
 * Recreates the database of the run. Part of the console's start command and not
 * a `globalSetup`, which would run after the servers have booted.
 */
import postgres from 'postgres';
import { DATABASE } from './env';

async function main() {
	const { name, ...server } = DATABASE;
	if (!/^e2e_[a-z0-9_]+$/.test(name)) {
		throw new Error(`E2E_DB must start with "e2e_", got "${name}"`);
	}
	const admin = postgres({ ...server, database: 'postgres', max: 1, onnotice: () => {} });
	try {
		await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
		await admin.unsafe(`CREATE DATABASE ${name}`);
	} finally {
		await admin.end();
	}
}

main().catch((error: unknown) => {
	console.error('[e2e] could not prepare the database:', error);
	process.exit(1);
});
