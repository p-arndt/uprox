import type { Locale } from '#lib/paraglide/runtime.js';

/** The language a name is written in: the reader's by default, English for the CSV export. */
export interface TextOptions {
	locale?: Locale;
}

/** A message that is looked up when it is called, never once and kept. */
export type Text = (options?: TextOptions) => string;
