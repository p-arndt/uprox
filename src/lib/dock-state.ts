/** Remembers whether the desktop dock shows labels; read by the layout's server load. */
export const DOCK_COOKIE = 'uprox_dock';
const ONE_YEAR_S = 60 * 60 * 24 * 365;

export function persistDockExpanded(expanded: boolean) {
	document.cookie = `${DOCK_COOKIE}=${expanded ? 'expanded' : 'collapsed'}; path=/; max-age=${ONE_YEAR_S}; samesite=lax`;
}
