/** Model aliases: a client-facing name with targets the gateway tries in order. */
import { asc, eq, inArray } from 'drizzle-orm';
import type { Access, Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { modelAlias, providerConnection } from '#lib/server/db/schema.ts';
import { InputError, requireId, requireText, uniqueOr } from '#lib/server/input.ts';
import { m } from '#lib/paraglide/messages.js';

export type AliasView = typeof modelAlias.$inferSelect;

const MAX_TARGETS = 10;
const MAX_NAME = 200;

/** Every alias by name. Any role may see them: they are names clients can use. */
export async function listAliases(access: Access): Promise<AliasView[]> {
	if (!access.hasAccess) return [];
	return db.select().from(modelAlias).orderBy(asc(modelAlias.name));
}

function checkModelName(value: string, field: string, kind: 'name' | 'target'): string {
	const name = requireText(
		value,
		field,
		kind === 'name' ? m.aliases_label_name() : m.aliases_label_target(),
		MAX_NAME
	);
	if (/[\s*,]/.test(name)) {
		throw new InputError(
			kind === 'name' ? m.aliases_name_chars() : m.aliases_target_chars(),
			400,
			field
		);
	}
	if (name.startsWith('/') || name.endsWith('/')) {
		throw new InputError(
			kind === 'name' ? m.aliases_name_slash() : m.aliases_target_slash(),
			400,
			field
		);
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
	const name = checkModelName(input.name, 'name', 'name');
	const targets = [
		...new Set(
			input.targets.filter((t) => t.trim()).map((t) => checkModelName(t, 'targets', 'target'))
		)
	];
	if (targets.length === 0) throw new InputError(m.aliases_add_target(), 400, 'targets');
	if (targets.length > MAX_TARGETS) {
		throw new InputError(m.aliases_max_targets({ max: MAX_TARGETS }), 400, 'targets');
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
		throw new InputError(m.aliases_name_slug_taken(), 400, 'name');
	}
	if (targets.length === 1 && targets[0] === name) {
		throw new InputError(m.aliases_target_self(), 400, 'targets');
	}
	return { name, targets };
}

export async function createAlias(
	actor: Actor,
	input: { name: string; targets: readonly string[] }
): Promise<{ id: string }> {
	actor.access.require('connections.write');
	return uniqueOr(m.aliases_name_taken, 'name', () =>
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
	const aliasId = requireId(id, m.aliases_not_found());
	await uniqueOr(m.aliases_name_taken, 'name', () =>
		db.transaction(async (tx) => {
			const values = await checkAlias(tx, input);
			const [row] = await tx
				.update(modelAlias)
				.set(values)
				.where(eq(modelAlias.id, aliasId))
				.returning({ id: modelAlias.id });
			if (!row) throw new InputError(m.aliases_not_found(), 404);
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
	const aliasId = requireId(id, m.aliases_not_found());
	await db.transaction(async (tx) => {
		const [row] = await tx
			.delete(modelAlias)
			.where(eq(modelAlias.id, aliasId))
			.returning({ name: modelAlias.name });
		if (!row) throw new InputError(m.aliases_not_found(), 404);
		await writeAudit(tx, actor, {
			action: 'alias.delete',
			targetType: 'alias',
			targetId: aliasId,
			targetName: row.name
		});
	});
}
