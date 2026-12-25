/** The rules of an alias's ordered target list. */

import { m } from '#lib/paraglide/messages.js';

export const MAX_TARGETS = 10;

export interface TargetContext {
	/** in the order the gateway uses */
	connections: readonly { id: string; slug: string; provider: string }[];
	/** models by connection id; null while the gateway does not answer */
	listed: Readonly<Record<string, readonly string[]>> | null;
	aliases: readonly string[];
}

/** Model names to offer: each model once, and per connection when several serve it. */
export function targetOptions(context: TargetContext, known: readonly string[]): string[] {
	const slugs = new Map<string, string[]>();
	for (const connection of context.connections) {
		for (const model of new Set(context.listed?.[connection.id] ?? [])) {
			slugs.set(model, [...(slugs.get(model) ?? []), connection.slug]);
		}
	}
	if (slugs.size === 0) return [...known];
	return [...slugs]
		.sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
		.flatMap(([model, by]) => [
			model,
			...(by.length > 1 ? by.map((slug) => `${slug}/${model}`) : [])
		]);
}

/** Whether a connection lists the name; null when that cannot be known. */
export function isServed(name: string, { connections, listed }: TargetContext): boolean | null {
	if (!listed) return null;
	const slash = name.indexOf('/');
	const forced = slash > 0 ? connections.find((c) => c.slug === name.slice(0, slash)) : undefined;
	const model = forced ? name.slice(slash + 1) : name;
	const candidates = forced ? [forced] : connections;
	if (candidates.some((c) => listed[c.id]?.includes(model))) return true;
	// an empty list has not been read yet, and Azure serves deployments it does not list
	const unsure = candidates.some((c) => !listed[c.id]?.length || c.provider === 'azure');
	return unsure ? null : false;
}

/** What is wrong with a target, as a hint that does not block saving. */
export function targetHint(target: string, context: TargetContext): string | null {
	const name = target.trim();
	if (!name) return null;
	const served = isServed(name, context);
	if (served) return null;
	if (context.aliases.includes(name)) {
		return m.aliases_hint_is_alias();
	}
	return served === false ? m.aliases_hint_not_served() : null;
}

export function moved<T>(items: readonly T[], from: number, to: number): T[] {
	const next = [...items];
	const [item] = next.splice(from, 1);
	if (item !== undefined) next.splice(to, 0, item);
	return next;
}

/** The message per entry, null where nothing is wrong. */
export function targetErrors(targets: readonly string[]): (string | null)[] {
	const names = targets.map((target) => target.trim());
	return names.map((name, i) => {
		if (!name) return i === 0 ? m.aliases_choose_model() : m.aliases_choose_or_remove();
		return names.indexOf(name) < i ? m.aliases_already_listed() : null;
	});
}
