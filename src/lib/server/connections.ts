/**
 * Provider connections: one upstream account each. The provider key goes in
 * encrypted and never comes out of this module again; only the gateway reads it.
 */
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { Access, Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { encrypt } from '#lib/server/crypto.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import {
	modelAlias,
	project,
	providerConnection,
	settings,
	team,
	token
} from '#lib/server/db/schema.ts';
import {
	testGatewayConnection,
	type ConnectionTest,
	type GatewayResult
} from '#lib/server/gateway-client.ts';
import { InputError, requireId, requireText, slugify, uniqueOr } from '#lib/server/input.ts';
import { getProvider, type ProviderDef } from '#lib/server/providers.ts';

type ConnectionRow = typeof providerConnection.$inferSelect;

export interface ConnectionView {
	id: string;
	/** addressable in model names: "azure-eu/gpt-6.2-sol" */
	slug: string;
	provider: string;
	label: string;
	priority: number;
	nativeResponses: boolean;
	createdAt: Date;
	updatedAt: Date;
	/** the two below are null for readers without `connections.write` */
	baseUrl: string | null;
	/** last characters of the key; also null when there is no key to hint at */
	keyHint: string | null;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SLUG_TAKEN = 'Another connection uses this slug';
/** Four characters of a shorter key would give too much of it away. */
const MIN_HINT_KEY_LENGTH = 16;

/** Every connection, best first. Any role may see their names, to pick from them. */
export async function listConnections(access: Access): Promise<ConnectionView[]> {
	if (!access.hasAccess) return [];
	const rows = await db
		.select({
			id: providerConnection.id,
			slug: providerConnection.slug,
			provider: providerConnection.provider,
			label: providerConnection.label,
			priority: providerConnection.priority,
			nativeResponses: providerConnection.nativeResponses,
			createdAt: providerConnection.createdAt,
			updatedAt: providerConnection.updatedAt,
			baseUrl: providerConnection.baseUrl,
			keyHint: providerConnection.keyHint
		})
		.from(providerConnection)
		// the order the gateway tries them in
		.orderBy(desc(providerConnection.priority), asc(providerConnection.createdAt));
	if (access.can('connections.write')) return rows;
	return rows.map((row) => ({ ...row, baseUrl: null, keyHint: null }));
}

function checkSlug(value: string): string {
	const slug = value.trim();
	if (!SLUG.test(slug)) {
		throw new InputError(
			'Use 1 to 63 lower-case letters, digits and dashes, starting with a letter or digit',
			400,
			'slug'
		);
	}
	return slug;
}

function requireProvider(id: string): ProviderDef {
	const def = getProvider(id);
	if (!def) throw new InputError('Unknown provider', 400, 'provider');
	return def;
}

/**
 * The normalized base URL. Rebuilt from the parsed parts, so what is stored is
 * what was checked. Messages never echo the input, which may hold a credential.
 */
function checkBaseUrl(def: ProviderDef, value: string | null | undefined): string | null {
	const raw = value?.trim() ?? '';
	const reject = (message: string): never => {
		throw new InputError(message, 400, 'baseUrl');
	};
	if (!def.requiresEndpoint) {
		return raw ? reject(`${def.label} has a fixed address; leave the base URL empty`) : null;
	}
	if (!raw) return reject('Base URL is required');
	if (raw.length > 2000 || !URL.canParse(raw)) return reject('Enter a valid URL');
	const url = new URL(raw);
	if (url.protocol !== 'https:' && !(def.allowsHttp && url.protocol === 'http:')) {
		return reject(
			def.allowsHttp ? 'The URL must start with https:// or http://' : 'The URL must use https://'
		);
	}
	if (url.username || url.password) {
		return reject('Put credentials in the key field, not in the URL');
	}
	if (/[?#]/.test(raw)) return reject('The URL must not contain a query or fragment');
	return url.origin + url.pathname.replace(/\/+$/, '');
}

function checkKey(def: ProviderDef, value: string | null | undefined): string {
	const key = value?.trim() ?? '';
	if (!key && !def.optionalAuth) throw new InputError('A key is required', 400, 'key');
	// it becomes a header value
	if (/[^\x21-\x7e]/.test(key) && !def.optionalAuth) {
		throw new InputError('The key contains invalid characters', 400, 'key');
	}
	if (key.length > 4000 || /\p{Cc}/u.test(key)) {
		throw new InputError('The key is not valid', 400, 'key');
	}
	return key;
}

function keyColumns(def: ProviderDef, key: string) {
	// an optional credential is "user:password", whose end is the password's
	const hintable = !def.optionalAuth && key.length >= MIN_HINT_KEY_LENGTH;
	return { encryptedKey: encrypt(key), keyHint: hintable ? key.slice(-4) : null };
}

function checkPriority(value: number): number {
	if (!Number.isInteger(value) || Math.abs(value) > 1_000_000) {
		throw new InputError('Priority must be a whole number', 400, 'priority');
	}
	return value;
}

export async function createConnection(
	actor: Actor,
	input: {
		provider: string;
		label: string;
		/** derived from the label when blank */
		slug?: string;
		baseUrl?: string | null;
		/** optional for providers that work without one */
		key?: string | null;
		priority?: number;
		nativeResponses?: boolean;
	}
): Promise<{ id: string; slug: string }> {
	actor.access.require('connections.write');
	const def = requireProvider(input.provider);
	const label = requireText(input.label, 'label', 'Label');
	const slug = checkSlug(input.slug?.trim() || slugify(label) || def.id);
	const values = {
		provider: def.id,
		label,
		slug,
		baseUrl: checkBaseUrl(def, input.baseUrl),
		priority: checkPriority(input.priority ?? 0),
		nativeResponses: Boolean(def.configurableResponses && input.nativeResponses),
		createdByUserId: actor.userId,
		...keyColumns(def, checkKey(def, input.key))
	};
	return uniqueOr(SLUG_TAKEN, 'slug', () =>
		db.transaction(async (tx) => {
			const [row] = await tx
				.insert(providerConnection)
				.values(values)
				.returning({ id: providerConnection.id });
			if (!row) throw new Error('Connection insert returned no row');
			await writeAudit(tx, actor, {
				action: 'connection.create',
				targetType: 'connection',
				targetId: row.id,
				targetName: slug,
				detail: def.id
			});
			return { id: row.id, slug };
		})
	);
}

async function lockConnection(tx: Transaction, id: string): Promise<ConnectionRow> {
	const [row] = await tx
		.select()
		.from(providerConnection)
		.where(eq(providerConnection.id, requireId(id, 'Connection')))
		.for('update');
	if (!row) throw new InputError('Connection not found', 404);
	return row;
}

/** An alias names connections by slug, so a slug in use must not disappear. */
async function requireUnusedSlug(tx: Transaction, slug: string): Promise<void> {
	const aliases = await tx
		.select({ name: modelAlias.name, targets: modelAlias.targets })
		.from(modelAlias);
	const user = aliases.find((a) => a.targets.some((t) => t.startsWith(`${slug}/`)));
	if (user) throw new InputError(`The alias "${user.name}" uses this connection`, 409, 'slug');
}

/**
 * Changes everything but the provider. Pointing a connection at another host
 * needs the key again: otherwise whoever may edit connections could have the
 * stored key sent to a server of their own.
 */
export async function updateConnection(
	actor: Actor,
	id: string,
	patch: {
		label?: string;
		slug?: string;
		baseUrl?: string | null;
		priority?: number;
		nativeResponses?: boolean;
		key?: string;
	}
): Promise<void> {
	actor.access.require('connections.write');
	await uniqueOr(SLUG_TAKEN, 'slug', () =>
		db.transaction(async (tx) => {
			const row = await lockConnection(tx, id);
			const def = requireProvider(row.provider);
			const set: Partial<ConnectionRow> = {};
			if (patch.label !== undefined) set.label = requireText(patch.label, 'label', 'Label');
			if (patch.slug !== undefined) set.slug = checkSlug(patch.slug);
			if (patch.baseUrl !== undefined) set.baseUrl = checkBaseUrl(def, patch.baseUrl);
			if (patch.priority !== undefined) set.priority = checkPriority(patch.priority);
			if (patch.nativeResponses !== undefined) {
				set.nativeResponses = Boolean(def.configurableResponses && patch.nativeResponses);
			}
			const changed: Partial<ConnectionRow> = Object.fromEntries(
				Object.entries(set).filter(([key, value]) => value !== row[key as keyof ConnectionRow])
			);
			const fields = Object.keys(changed);
			if (changed.slug) await requireUnusedSlug(tx, row.slug);
			const movesHost =
				changed.baseUrl &&
				(!row.baseUrl || new URL(changed.baseUrl).origin !== new URL(row.baseUrl).origin);
			if (movesHost && patch.key === undefined) {
				throw new InputError('Enter the key again to use another host', 400, 'key');
			}
			if (patch.key !== undefined) {
				Object.assign(changed, keyColumns(def, checkKey(def, patch.key)));
				fields.push('key');
			}
			if (fields.length === 0) return;
			await tx.update(providerConnection).set(changed).where(eq(providerConnection.id, row.id));
			await writeAudit(tx, actor, {
				action: 'connection.update',
				targetType: 'connection',
				targetId: row.id,
				targetName: changed.slug ?? row.slug,
				detail: fields.join(', ')
			});
		})
	);
}

/** A blank key removes the credential of a provider that works without one. */
export async function rotateConnectionKey(actor: Actor, id: string, key: string): Promise<void> {
	await updateConnection(actor, id, { key });
}

/**
 * Also drops the id from every allowlist. A list that held nothing else ends up
 * empty and allows nothing, so deleting a connection never widens access.
 */
export async function deleteConnection(actor: Actor, id: string): Promise<void> {
	actor.access.require('connections.write');
	await db.transaction(async (tx) => {
		const row = await lockConnection(tx, id);
		await requireUnusedSlug(tx, row.slug);
		for (const table of [settings, team, project, token]) {
			const column = table.allowedConnections;
			await tx
				.update(table)
				.set({ allowedConnections: sql`array_remove(${column}, ${row.id}::uuid)` })
				.where(sql`${row.id}::uuid = any(${column})`);
		}
		await tx.delete(providerConnection).where(eq(providerConnection.id, row.id));
		await writeAudit(tx, actor, {
			action: 'connection.delete',
			targetType: 'connection',
			targetId: row.id,
			targetName: row.slug,
			detail: row.provider
		});
	});
}

/** Has the gateway call the provider with the stored key. */
export async function testConnection(
	actor: Actor,
	id: string
): Promise<GatewayResult<ConnectionTest>> {
	actor.access.require('connections.write');
	return testGatewayConnection(requireId(id, 'Connection'));
}
