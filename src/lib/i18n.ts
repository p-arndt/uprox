/** What the console needs on top of the generated messages in `#lib/paraglide`. */
import { getLocale, type Locale } from '#lib/paraglide/runtime.js';

/** Every language under its own name, so people find theirs in a console they cannot read. */
export const LANGUAGES: Record<Locale, string> = {
	en: 'English',
	de: 'Deutsch',
	fr: 'Français',
	es: 'Español',
	it: 'Italiano',
	nl: 'Nederlands'
};

/**
 * Stands in for markup inside a message, such as a link in the middle of a sentence. Pass it as
 * the input and split the result with {@link aroundSlot}: word order differs between languages,
 * so a sentence must stay one message.
 */
export const SLOT = '[[slot]]';

/** The text before and after the {@link SLOT}. */
export function aroundSlot(message: string): [before: string, after: string] {
	const [before = '', after = ''] = message.split(SLOT);
	return [before, after];
}

/** A label inside a sentence, as in "Sort by name". German keeps the capital of its nouns. */
export const inSentence = (label: string): string =>
	getLocale() === 'de' ? label : label.toLowerCase();
