/**
 * The scope switcher's server side. A scope is validated against what the caller
 * may see, then every scoped query takes it as one more narrowing (see
 * usage-queries/predicates.ts). Anything that does not resolve — a missing id, a
 * team the caller is not in, a project of another team — reads as "All", so the
 * response never tells a caller whether an id exists.
 */
import type { Cookies } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, project, team } from '#lib/server/db/schema.ts';
import { visibilityOf, type Actor, type Visibility } from '#lib/permissions.ts';
import { canSeeProject, inVisibleProjects, inVisibleTeams } from '#lib/server/visibility.ts';
import {
	NO_SCOPE_SELECTION,
	SCOPE_COOKIE,
	readScopeParams,
	scopeFromCookie,
	serializeScopeCookie,
	type ScopeSelection
} from '#lib/features/scope/scope.ts';

/** The validated scope, as the ids the queries filter on. Null means "All". */
export interface ResolvedScope {
	teamId: string | null;
	projectId: string | null;
	environmentId: string | null;
}

export const NO_SCOPE: ResolvedScope = { teamId: null, projectId: null, environmentId: null };

/** A year: a UI preference, like the usage window. */
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The scope a request is in. The URL wins when it carries any scope param;
 * otherwise the remembered cookie applies. A URL scope is written back to the
 * cookie, so the next scoped page opened without params lands on the same scope.
 */
export async function resolveScope(
	url: URL,
	cookies: Cookies,
	actor: Actor
): Promise<ResolvedScope> {
	const fromUrl = readScopeParams(url.searchParams);
	const requested = fromUrl ?? scopeFromCookie(cookies.get(SCOPE_COOKIE));
	if (fromUrl) {
		cookies.set(SCOPE_COOKIE, serializeScopeCookie(fromUrl), {
			path: '/',
			maxAge: COOKIE_MAX_AGE,
			sameSite: 'lax',
			httpOnly: true
		});
	}
	return validateSelection(requested ?? NO_SCOPE_SELECTION, visibilityOf(actor));
}

/**
 * Turn a requested selection into ids, dropping every part that does not resolve
 * for this caller. A project is kept only inside the resolved team (if any), and
 * an environment only inside the resolved project.
 */
export async function validateSelection(
	selection: ScopeSelection,
	visible: Visibility | null
): Promise<ResolvedScope> {
	const teamId = selection.team ? await visibleTeamId(selection.team, visible) : null;
	const projectId = selection.project
		? await visibleProjectId(selection.project, teamId, visible)
		: null;
	const environmentId =
		selection.env && projectId ? await environmentIdOf(selection.env, projectId) : null;
	return { teamId, projectId, environmentId };
}

async function visibleTeamId(slug: string, visible: Visibility | null): Promise<string | null> {
	const [row] = await db
		.select({ id: team.id })
		.from(team)
		.where(and(eq(team.slug, slug), isNull(team.deletedAt), inVisibleTeams(team.id, visible)))
		.limit(1);
	return row?.id ?? null;
}

async function visibleProjectId(
	id: string,
	teamId: string | null,
	visible: Visibility | null
): Promise<string | null> {
	if (!UUID.test(id)) return null;
	const [row] = await db
		.select({ id: project.id, teamId: project.teamId, ownerUserId: project.ownerUserId })
		.from(project)
		.where(and(eq(project.id, id), isNull(project.deletedAt)))
		.limit(1);
	if (!row || !canSeeProject(visible, row)) return null;
	// a project outside the chosen team reads as "All", the same as a missing one
	if (teamId !== null && row.teamId !== teamId) return null;
	return row.id;
}

async function environmentIdOf(slug: string, projectId: string): Promise<string | null> {
	const [row] = await db
		.select({ id: environment.id })
		.from(environment)
		.where(
			and(
				eq(environment.projectId, projectId),
				eq(environment.slug, slug),
				isNull(environment.deletedAt)
			)
		)
		.limit(1);
	return row?.id ?? null;
}

/** One option in a scope picker: the label and the value the URL carries. */
export interface ScopeTeamOption {
	id: string;
	name: string;
	slug: string;
}

export interface ScopeProjectOption {
	id: string;
	name: string;
	teamId: string | null;
	/** a sandbox has no team and is shown as "My sandbox" */
	sandbox: boolean;
}

export interface ScopeEnvironmentOption {
	id: string;
	name: string;
	slug: string;
}

export interface ScopeOptions {
	teams: ScopeTeamOption[];
	projects: ScopeProjectOption[];
	/** the environments of the resolved project; empty until a project is chosen */
	environments: ScopeEnvironmentOption[];
}

/** Everything the switcher offers the caller, limited to what they may see. */
export async function loadScopeOptions(actor: Actor, scope: ResolvedScope): Promise<ScopeOptions> {
	const visible = visibilityOf(actor);
	const [teams, projects, environments] = await Promise.all([
		db
			.select({ id: team.id, name: team.name, slug: team.slug })
			.from(team)
			.where(and(isNull(team.deletedAt), inVisibleTeams(team.id, visible)))
			.orderBy(asc(team.createdAt)),
		db
			.select({ id: project.id, name: project.name, teamId: project.teamId })
			.from(project)
			.where(and(isNull(project.deletedAt), inVisibleProjects(project, visible)))
			.orderBy(asc(project.name)),
		scope.projectId
			? db
					.select({ id: environment.id, name: environment.name, slug: environment.slug })
					.from(environment)
					.where(and(eq(environment.projectId, scope.projectId), isNull(environment.deletedAt)))
					.orderBy(asc(environment.createdAt))
			: Promise.resolve([])
	]);
	return {
		teams,
		projects: projects.map((p) => ({
			id: p.id,
			name: p.name,
			teamId: p.teamId,
			sandbox: p.teamId === null
		})),
		environments
	};
}
