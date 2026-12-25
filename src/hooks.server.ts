import { building } from '$app/env';
import { IMPORT_POSTGRES_DB } from '$app/env/private';
import { loadAccess } from '#lib/server/access.ts';
import { auth } from '#lib/server/auth.ts';
import { isPublicAuthRoute } from '#lib/server/auth-config.ts';
import {
	MIGRATIONS_FOLDER,
	refuseLegacyDatabase,
	seedConfiguration
} from '#lib/server/bootstrap.ts';
import { startBudgetAlerts } from '#lib/server/budget-alerts.ts';
import { connectionOptions, db } from '#lib/server/db/index.ts';
import { importLegacyDatabase } from '#lib/server/legacy-import.ts';
import { startLogRetention } from '#lib/server/log-retention.ts';
import { logError, safeText } from '#lib/server/log.ts';
import { seedDefaultModelPrices } from '#lib/server/pricing.ts';
import { priceSyncEnabled, seedDefaultsForSync, startPriceSync } from '#lib/server/price-sync.ts';
import { isSetupComplete } from '#lib/server/setup.ts';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { redirect } from '@sveltejs/kit';
import {
	sequence,
	type Handle,
	type HandleServerError,
	type ServerInit
} from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

/**
 * pg_advisory_lock key serialising migrate + seed across replicas. Arbitrary
 * but fixed: every uprox version must use the same value. Passed as a string
 * and cast server-side because the key is a bigint.
 */
const MIGRATION_LOCK_KEY = '7315220461190427';

export const init: ServerInit = async () => {
	try {
		await db.execute(`SELECT NOW()`);
		console.log('Database connected successfully');
	} catch (error) {
		logError('Failed to connect to database', error);
		throw error;
	}

	// Drizzle's migrator takes no lock, so replicas booting together would race.
	// A session-level advisory lock must be released on the connection that took
	// it, hence a dedicated single-connection client instead of the pool (whose
	// reserve() lacks the begin() the migrator needs). No statement_timeout on
	// it: waiting for another replica's migration must not abort the lock call.
	// Needs a direct Postgres connection (or PgBouncer in session mode).
	const lockClient = postgres({ ...connectionOptions, max: 1 });
	try {
		console.log('Waiting for migration lock');
		await lockClient`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY}::bigint)`;
		try {
			const lockDb = drizzle(lockClient);
			await refuseLegacyDatabase(lockDb);
			await migrate(lockDb, { migrationsFolder: MIGRATIONS_FOLDER });
			console.log('Migrations completed successfully');
			await seedConfiguration();
			if (IMPORT_POSTGRES_DB?.trim()) await importLegacyDatabase(IMPORT_POSTGRES_DB.trim());

			// Platform-default model prices live in code, not in a migration. Idempotent.
			// With the LiteLLM sync on (started below, after the lock), an instance that
			// has synced before keeps its synced prices instead of rolling back to the
			// code list; see seedDefaultsForSync.
			const syncPrices = priceSyncEnabled();
			if (syncPrices) await seedDefaultsForSync();
			else await seedDefaultModelPrices();
			console.log('Default model prices seeded');
			if (syncPrices && !building) startPriceSync();
		} finally {
			// Never mask the migration error; a dropped session frees the lock anyway.
			await lockClient`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY}::bigint)`.catch((error) =>
				logError('Failed to release migration lock', error)
			);
		}
	} finally {
		await lockClient.end({ timeout: 5 });
	}
	if (!building) {
		startBudgetAlerts();
		startLogRetention();
	}
};

/**
 * Gate the whole app behind one-time setup. Until the organization has an owner,
 * every request is funnelled to `/setup`; once it has one, `/setup` itself is
 * closed off so the wizard can't be replayed.
 *
 * `/api/auth/**` is exempted during bootstrap so the OIDC sign-in flow can
 * complete (start on `/setup`, hop to the IdP, land on better-auth's
 * callback) — otherwise the callback would be hijacked back to `/setup`.
 */
const handleSetup: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;
	// The route, not the path: SvelteKit decodes a path before it looks for the page, so
	// "/%73etup" is the wizard as well.
	const onSetup = event.route.id === '/setup';
	const isAuthApi = path.startsWith('/api/auth/');
	// Load-balancer probe must answer 200 even before setup is done.
	if (path === '/healthz') return resolve(event);
	if (await isSetupComplete()) {
		if (onSetup) redirect(302, '/login');
	} else if (!onSetup && !isAuthApi) {
		redirect(302, '/setup');
	}
	return resolve(event);
};

/**
 * Closes better-auth's HTTP API except for the SSO callback. Its sign-up endpoint
 * would let anyone create an account, and its sign-in endpoint would let them
 * guess passwords past the limit of the login action. The form actions call
 * `auth.api` in process and never come through here.
 */
const handleAuthApi: Handle = ({ event, resolve }) => {
	const path = event.url.pathname;
	if (path.startsWith('/api/auth/') && !isPublicAuthRoute(event.request.method, path)) {
		return Response.json({ error: 'Not available.' }, { status: 403 });
	}
	return resolve(event);
};

const handleBetterAuth: Handle = async ({ event, resolve }) => {
	const session = await auth.api.getSession({ headers: event.request.headers });

	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
		event.locals.access = await loadAccess(session.user.id);
	}

	return svelteKitHandler({ event, resolve, auth, building });
};

/**
 * One line per HTTP request: `[access] METHOD path -> status (ms)`. Skips
 * SvelteKit static assets and auth chatter so logs stay readable. Set
 * `ACCESS_LOG=verbose` to log everything.
 */
const handleAccessLog: Handle = async ({ event, resolve }) => {
	const start = Date.now();
	const response = await resolve(event);
	// the id in an invitation link is a credential
	const path = safeText(event.url.pathname);
	const verbose = process.env.ACCESS_LOG === 'verbose';
	const skip =
		!verbose &&
		(path.startsWith('/_app/') ||
			path.startsWith('/@') ||
			path === '/favicon.ico' ||
			path === '/healthz' ||
			path.startsWith('/api/auth/'));
	if (!skip) {
		console.log(
			`[access] ${event.request.method} ${path} -> ${response.status} (${Date.now() - start}ms)`
		);
	}
	return response;
};

/** Makes the reader's language known to every message this request renders or returns. */
const handleLanguage: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ locale }) =>
		resolve(event, { transformPageChunk: ({ html }) => html.replace('%lang%', locale) })
	);

export const handle: Handle = sequence(
	handleAccessLog,
	handleLanguage,
	handleSetup,
	handleAuthApi,
	handleBetterAuth
);

/**
 * SvelteKit's default would print the error with its query parameters and the
 * address, which can be an invitation link. Only unexpected errors are logged:
 * refusals and unknown pages are in the access log.
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return { message: error.message };
	logError(`[error] ${event.request.method} ${event.route.id}`, error);
	return { message: 'Internal Error' };
};
