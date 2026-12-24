/** The views of one team's page. */
import type { ReadonlyURLSearchParams } from '$app/state';

export type TeamTab = 'projects' | 'usage' | 'limits' | 'access';

/**
 * The open view. The usage controls rebuild the query string without `tab` but
 * always with `range`, so a range alone means usage. A view the reader may not
 * open falls back to the first one.
 */
export function openTab(params: ReadonlyURLSearchParams, allowed: readonly TeamTab[]): TeamTab {
	const wanted = params.get('tab') ?? (params.has('range') ? 'usage' : 'projects');
	return allowed.find((t) => t === wanted) ?? 'projects';
}
