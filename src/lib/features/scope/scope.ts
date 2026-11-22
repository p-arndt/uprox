/**
 * The scope switcher's state: which team, project and environment the scoped
 * pages are narrowed to. Pure and client-safe; the server validates it against
 * what the caller may see (see #lib/server/scope.ts).
 *
 * The URL carries it as `?team=<slug>&project=<id>&env=<slug>`. Team and env
 * are slugs because they read well and env slugs are only unique per project;
 * a project is its id because projects have no slug. An empty value means "All".
 */

export const SCOPE_TEAM_PARAM = 'team';
export const SCOPE_PROJECT_PARAM = 'project';
export const SCOPE_ENV_PARAM = 'env';
export const SCOPE_PARAMS = [SCOPE_TEAM_PARAM, SCOPE_PROJECT_PARAM, SCOPE_ENV_PARAM] as const;

/** Remembers the last scope a user picked, applied when a scoped page opens without params. */
export const SCOPE_COOKIE = 'uprox_scope';

/** The pages the switcher narrows, by route id. Org-global pages ignore the scope. */
export const SCOPED_ROUTE_IDS: readonly string[] = [
	'/app',
	'/app/audit',
	'/app/usage',
	'/app/tokens',
	'/app/models',
	'/app/models/[model]'
];

/** The read side of URLSearchParams; the page store hands out the readonly flavour. */
export interface ReadableParams {
	has(name: string): boolean;
	get(name: string): string | null;
	toString(): string;
}

/** A scope as asked for: team slug, project id and env slug. Null means "All". */
export interface ScopeSelection {
	team: string | null;
	project: string | null;
	env: string | null;
}

export const NO_SCOPE_SELECTION: ScopeSelection = { team: null, project: null, env: null };

/** Longest value accepted for any scope part; anything longer is noise, not a slug or id. */
const MAX_VALUE_LENGTH = 64;

function clean(value: string | null | undefined): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed && trimmed.length <= MAX_VALUE_LENGTH ? trimmed : null;
}

/**
 * The scope the URL asks for, or null when the URL carries none of the scope
 * params. An empty param (`?team=`) is an explicit "All", which is different
 * from an absent one: only an absent scope falls back to the remembered cookie.
 */
export function readScopeParams(params: ReadableParams): ScopeSelection | null {
	if (!SCOPE_PARAMS.some((key) => params.has(key))) return null;
	return {
		team: clean(params.get(SCOPE_TEAM_PARAM)),
		project: clean(params.get(SCOPE_PROJECT_PARAM)),
		env: clean(params.get(SCOPE_ENV_PARAM))
	};
}

/** The remembered scope from the cookie. Client-writable, so it is read like a URL. */
export function scopeFromCookie(raw: string | undefined): ScopeSelection | null {
	if (!raw) return null;
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!data || typeof data !== 'object') return null;
	const o = data as Record<string, unknown>;
	return {
		team: clean(typeof o.team === 'string' ? o.team : null),
		project: clean(typeof o.project === 'string' ? o.project : null),
		env: clean(typeof o.env === 'string' ? o.env : null)
	};
}

export function serializeScopeCookie(selection: ScopeSelection): string {
	return JSON.stringify({
		team: selection.team ?? '',
		project: selection.project ?? '',
		env: selection.env ?? ''
	});
}

/**
 * Write the selection into a copy of `params`. Every scope key is always set,
 * empty for "All": an absent key would let the remembered cookie re-apply the
 * scope the user just cleared.
 */
export function applyScopeParams(
	params: ReadableParams,
	selection: ScopeSelection
): URLSearchParams {
	const next = new URLSearchParams(params.toString());
	next.set(SCOPE_TEAM_PARAM, selection.team ?? '');
	next.set(SCOPE_PROJECT_PARAM, selection.project ?? '');
	next.set(SCOPE_ENV_PARAM, selection.env ?? '');
	return next;
}

/** The scope keys of `params` as a query string, without the leading `?`. */
export function scopeSearch(params: ReadableParams): string {
	const next = new URLSearchParams();
	for (const key of SCOPE_PARAMS) {
		if (params.has(key)) next.set(key, params.get(key) ?? '');
	}
	return next.toString();
}

/** A nav href that keeps the current scope, so moving between scoped pages keeps the scope. */
export function hrefWithScope(href: string, search: string): string {
	return search ? `${href}?${search}` : href;
}
