import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import settings from '../../project.inlang/settings.json' with { type: 'json' };

type Messages = Record<string, unknown>;

function read(locale: string): Messages {
	const files = readdirSync(`messages/${locale}`);
	return Object.assign(
		{},
		...files.map((file) => JSON.parse(readFileSync(`messages/${locale}/${file}`, 'utf8')))
	);
}

/** The texts of a message: one, or one per plural form. */
const texts = (message: unknown): string[] =>
	typeof message === 'string'
		? [message]
		: (message as { match: Record<string, string> }[]).flatMap((v) => Object.values(v.match));

const placeholders = (message: unknown) =>
	[...new Set(texts(message).flatMap((t) => t.match(/(?<!\\)\{\w+\}/g) ?? []))].sort();

const source = read(settings.baseLocale);

// A missing text falls back to English and a lost placeholder drops a value, both without an error.
describe.each(settings.locales.filter((l) => l !== settings.baseLocale))(
	'messages in %s',
	(locale) => {
		const translated = read(locale);

		it('has every message and no other', () => {
			expect(Object.keys(translated).sort()).toEqual(Object.keys(source).sort());
		});

		it('keeps the placeholders', () => {
			const changed = Object.keys(source).filter(
				(key) =>
					key in translated &&
					String(placeholders(translated[key])) !== String(placeholders(source[key]))
			);
			expect(changed).toEqual([]);
		});
	}
);
