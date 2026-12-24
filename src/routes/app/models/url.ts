/** Every search parameter of the page except the tab; the tabs share none of them. */
import type { ReadonlyURLSearchParams } from '$app/state';

export const ALL_CLEARED: Record<string, null> = Object.fromEntries(
	['q', 'provider', 'show', 'card', 'sort', 'dir', 'model', 'price', 'alias', 'new'].map((name) => [
		name,
		null
	])
);

/**
 * The query string after some changes. Null removes a parameter; '' keeps it, since
 * `price=` opens the dialog without a model.
 */
export function withParams(
	params: ReadonlyURLSearchParams,
	changes: Record<string, string | null>
): string {
	const next = new URLSearchParams(params.toString());
	for (const [name, value] of Object.entries(changes)) {
		if (value === null) next.delete(name);
		else next.set(name, value);
	}
	const query = next.toString();
	return query ? `?${query}` : '';
}
