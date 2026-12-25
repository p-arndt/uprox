/** Validation shared by the server modules, and how a rejected input reaches a form. */
import { m } from '#lib/paraglide/messages.js';
import { fail } from '@sveltejs/kit';

/** Input the user can correct. The message is shown to them as it is. */
export class InputError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 404 | 409 = 400,
		/** the form field at fault, when there is one */
		readonly field?: string
	) {
		super(message);
		this.name = 'InputError';
	}
}

/**
 * Turns an {@link InputError} into a form action failure. Everything else is
 * rethrown: a missing permission or a bug is not something to correct in a form.
 */
export function actionFailure<T extends Record<string, unknown>>(err: unknown, extra?: T) {
	if (!(err instanceof InputError)) throw err;
	return fail(err.status, { ...(extra as T), message: err.message, field: err.field });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isId(value: unknown): value is string {
	return typeof value === 'string' && UUID.test(value);
}

/** Postgres fails the whole statement on a malformed uuid, so ids are checked first. */
export function requireId(value: unknown, notFound: string): string {
	if (!isId(value)) throw new InputError(notFound, 404);
	return value.toLowerCase();
}

/** Any control character, so names cannot smuggle line breaks into mails or headers. */
const CONTROL = /\p{Cc}/u;

export function requireText(value: string, field: string, label: string, max = 100): string {
	const text = value.trim();
	if (!text) throw new InputError(m.components_input_required({ label }), 400, field);
	if (text.length > max) {
		throw new InputError(m.components_input_too_long({ label, max }), 400, field);
	}
	if (CONTROL.test(text))
		throw new InputError(m.components_input_invalid_characters({ label }), 400, field);
	return text;
}

/** Free text that may span lines; blank becomes null. */
export function optionalText(
	value: string | null | undefined,
	field: string,
	label: string,
	max = 500
): string | null {
	const text = value?.trim();
	if (!text) return null;
	if (text.length > max) {
		throw new InputError(m.components_input_too_long({ label, max }), 400, field);
	}
	return text;
}

/** A lower-case ASCII slug, or '' when the name holds no usable character. */
export function slugify(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+/, '')
		.slice(0, 63)
		.replace(/-+$/, '');
}

/** A slug for a name, derived from its code points when it has no ASCII letter or digit. */
export function slugFor(name: string): string {
	return (
		slugify(name) ||
		[...name.toLowerCase()].map((c) => (c.codePointAt(0) ?? 0).toString(36)).join('-')
	);
}

/** Whether a query failed on a unique index; drizzle wraps the driver's error. */
export function isUniqueViolation(err: unknown): boolean {
	for (let e = err; e instanceof Error; e = e.cause) {
		if ('code' in e && e.code === '23505') return true;
	}
	return false;
}

/** Runs a write and reports a unique index violation as `message`. */
export async function uniqueOr<T>(
	message: () => string | Promise<string>,
	field: string,
	run: () => Promise<T>
) {
	try {
		return await run();
	} catch (err) {
		if (isUniqueViolation(err)) throw new InputError(await message(), 409, field);
		throw err;
	}
}
