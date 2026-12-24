/** Model aliases: a client-facing name with targets the gateway tries in order. */
import { asc, eq, inArray } from 'drizzle-orm';
import type { Access, Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { modelAlias, providerConnection } from '#lib/server/db/schema.ts';
import { InputError, requireId, requireText, uniqueOr } from '#lib/server/input.ts';

export type AliasView = typeof modelAlias.$inferSelect;

const NAME_TAKEN = 'An alias with this name already exists';
const MAX_TARGETS = 10;
const MAX_NAME = 200;

/** Every alias by name. Any role may see them: they are names clients can use. */
export async function listAliases(access: Access): Promise<AliasView[]> {
	if (!access.hasAccess) return [];
	return db.select().from(modelAlias).orderBy(asc(modelAlias.name));
}

function checkModelName(value: string, field: string, label: string): string {
	const name = requireText(value, field, label, MAX_NAME);
	if (/[\s*,]/.test(name)) {
		throw new InputError(`${label} cannot contain spaces, commas or *`, 400, field);
	}
	if (name.startsWith('/') || name.endsWith('/')) {
		throw new InputError(`${label} cannot start or end with /`, 400, field);
	}
	return name;
}

/**
 * Checks name and targets. A target may use a prefix that is no connection,
 * because upstream names such as "meta-llama/llama-4" contain a slash too. The
 * alias itself may not start with a connection's slug: it would shadow a name
 * that forces that connection.
 */
async function checkAlias(tx: Transaction, input: { name: string; targets: readonly string[] }) {
	const name = checkModelName(input.name, 'name', 'Name');
	const targets = [
		...new Set(
			input.targets.filter((t) => t.trim()).map((t) => checkModelName(t, 'targets', 'A target'))
		)
	];
	if (targets.length === 0) throw new InputError('Add at least one target', 400, 'targets');
	if (targets.length > MAX_TARGETS) {
		throw new InputError(`An alias can have at most ${MAX_TARGETS} targets`, 400, 'targets');
	}
	const prefix = (value: string) =>
		value.includes('/') ? [value.slice(0, value.indexOf('/'))] : [];
	const slugs = [name, ...targets].flatMap(prefix);
	// the lock keeps a connection from being renamed or deleted before the commit
	const used = slugs.length
		? await tx
				.select({ slug: providerConnection.slug })
				.from(providerConnection)
				.where(inArray(providerConnection.slug, slugs))
				.for('share')
		: [];
	if (used.some((c) => name.startsWith(`${c.slug}/`))) {
		throw new InputError('The name starts with the slug of a connection', 400, 'name');
	}
	if (targets.length === 1 && targets[0] === name) {
		throw new InputError('An alias needs a target other than itself', 400, 'targets');
	}
	return { name, targets };
}

export async function createAlias(
	actor: Actor,
	input: { name: string; targets: readonly string[] }
): Promise<{ id: string }> {
	actor.access.require('connections.write');
	return uniqueOr(NAME_TAKEN, 'name', () =>
		db.transaction(async (tx) => {
			const values = await checkAlias(tx, input);
			const [row] = await tx.insert(modelAlias).values(values).returning({ id: modelAlias.id });
			if (!row) throw new Error('Alias insert returned no row');
			await writeAudit(tx, actor, {
				action: 'alias.create',
				targetType: 'alias',
				targetId: row.id,
				targetName: values.name,
				detail: values.targets.join(', ')
			});
			return row;
		})
	);
}

export async function updateAlias(
	actor: Actor,
	id: string,
	input: { name: string; targets: readonly string[] }
): Promise<void> {
	actor.access.require('connections.write');
	const aliasId = requireId(id, 'Alias');
	await uniqueOr(NAME_TAKEN, 'name', () =>
		db.transaction(async (tx) => {
			const values = await checkAlias(tx, input);
			const [row] = await tx
				.update(modelAlias)
				.set(values)
				.where(eq(modelAlias.id, aliasId))
				.returning({ id: modelAlias.id });
			if (!row) throw new InputError('Alias not found', 404);
			await writeAudit(tx, actor, {
				action: 'alias.update',
				targetType: 'alias',
				targetId: row.id,
				targetName: values.name,
				detail: values.targets.join(', ')
			});
		})
	);
}

export async function deleteAlias(actor: Actor, id: string): Promise<void> {
	actor.access.require('connections.write');
	const aliasId = requireId(id, 'Alias');
	await db.transaction(async (tx) => {
		const [row] = await tx
			.delete(modelAlias)
			.where(eq(modelAlias.id, aliasId))
			.returning({ name: modelAlias.name });
		if (!row) throw new InputError('Alias not found', 404);
		await writeAudit(tx, actor, {
			action: 'alias.delete',
			targetType: 'alias',
			targetId: aliasId,
			targetName: row.name
		});
	});
}
