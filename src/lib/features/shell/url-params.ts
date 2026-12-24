import { goto } from '$app/navigation';
import { page } from '$app/state';

/**
 * Changes search parameters in place: no new history entry, no scrolling, and the
 * focus stays where it is. An empty value removes the parameter.
 */
export function setParams(changes: Record<string, string | null>): Promise<void> {
	const url = new URL(page.url);
	for (const [key, value] of Object.entries(changes)) {
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
	}
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page
	return goto(url, { replaceState: true, keepFocus: true, noScroll: true });
}
