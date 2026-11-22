/**
 * Pure environment naming rules, shared by the server (API and form actions) and
 * the forms in the browser so both reject the same slugs.
 */

/** Name of the environment every project is created with (and that tokens default to). */
export const DEFAULT_ENVIRONMENT_NAME = 'production';

/** lowercase letters, digits and dashes; 1 to 40 characters, no leading dash */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function isValidEnvironmentSlug(slug: string): boolean {
	return SLUG_PATTERN.test(slug);
}

/** A URL-safe slug from a free-form name: "Staging EU" → "staging-eu". */
export function slugifyEnvironmentName(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40)
		.replace(/-+$/, '');
}

export const ENVIRONMENT_SLUG_TAKEN = 'An environment with this slug already exists in the project';
