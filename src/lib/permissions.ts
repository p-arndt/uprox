/**
 * Who may do what. This is the single source of truth for both the dashboard
 * (to show or hide controls) and the REST API and page actions (to enforce).
 *
 * Two levels decide access:
 *
 *   - the org role (`user.role`): owner and admin are Org admins and may do
 *     everything; viewer reads every team (projects, tokens, requests, costs)
 *     but changes nothing outside its own teams; member is a plain member and
 *     only acts and reads through its teams.
 *   - the team role (`team_member.role`): a team admin manages its team's
 *     settings, members, projects, environments and tokens. A plain team member
 *     may manage projects or create tokens only when the team's flags allow it.
 *
 * Kept free of server imports so the dashboard can call `can()` as well.
 */

export type OrgRole = 'owner' | 'admin' | 'viewer' | 'member';
export type TeamRole = 'admin' | 'member';

export type Capability =
	// org-only: instance configuration
	| 'providers:manage'
	| 'templates:manage'
	| 'pricing:manage'
	| 'settings:manage'
	// org-only: instance people and team creation or deletion
	| 'members:manage'
	| 'teams:admin'
	// scoped to a team: team settings, members and budget
	| 'team:manage'
	// scoped to a team: projects and their environments
	| 'projects:manage'
	// scoped to a team: tokens (a member may only touch tokens they created)
	| 'tokens:manage';

/** One team the actor belongs to, with the flags that widen a plain member's rights. */
export interface ActorTeam {
	teamId: string;
	role: TeamRole;
	membersCanCreateTokens: boolean;
	membersCanManageProjects: boolean;
}

/** The signed-in user as far as access is concerned. */
export interface Actor {
	userId: string;
	role: string;
	teams: ActorTeam[];
}

/**
 * What a check is about. Omit it to ask "may this actor do this anywhere?" (the
 * dashboard uses that to decide which nav entries and buttons to show). Pass
 * `teamId: null` for an object that belongs to no team: only Org admins pass.
 */
export interface PermissionScope {
	teamId?: string | null;
	/** the creator of a token; a plain member may only manage tokens they created */
	createdBy?: string | null;
	/**
	 * Set for a sandbox (a project with no team): its owner. The owner manages the
	 * sandbox's tokens and nothing else in it.
	 */
	sandboxOwnerId?: string | null;
}

/** Capabilities that only Org admins hold, whatever team they are in. */
const ORG_ONLY: ReadonlySet<Capability> = new Set([
	'providers:manage',
	'templates:manage',
	'pricing:manage',
	'settings:manage',
	'members:manage',
	'teams:admin'
]);

export function isOrgAdmin(role: string): boolean {
	return role === 'owner' || role === 'admin';
}

/**
 * Org viewer: read access to every team, for finance and audit. Writes still go
 * through `can()` like for a member, so a viewer who is also a team admin keeps
 * managing that team. Admin areas (providers, settings, members) stay hidden.
 */
export function isOrgViewer(role: string): boolean {
	return role === 'viewer';
}

/** Whether one team membership grants `action` within the scope. */
function teamGrants(
	team: ActorTeam,
	action: Capability,
	userId: string,
	scope: PermissionScope | undefined
): boolean {
	if (team.role === 'admin') return true;
	switch (action) {
		case 'projects:manage':
			return team.membersCanManageProjects;
		case 'tokens:manage':
			// creating a token has no creator yet; revoking one is limited to the creator
			return (
				team.membersCanCreateTokens &&
				(scope?.createdBy === undefined || scope.createdBy === userId)
			);
		default:
			return false;
	}
}

/**
 * Whether `actor` may perform `action`, optionally within `scope`. Unknown org
 * roles count as plain members.
 */
export function can(actor: Actor, action: Capability, scope?: PermissionScope): boolean {
	if (isOrgAdmin(actor.role)) return true;
	if (ORG_ONLY.has(action)) return false;
	// A sandbox is personal, so its owner needs no team flag for its tokens.
	if (scope?.sandboxOwnerId) {
		return scope.sandboxOwnerId === actor.userId && action === 'tokens:manage';
	}
	if (scope?.teamId === null) return false;

	const teams =
		scope?.teamId === undefined
			? actor.teams
			: actor.teams.filter((team) => team.teamId === scope.teamId);
	return teams.some((team) => teamGrants(team, action, actor.userId, scope));
}

/**
 * What an actor may read: the projects, tokens, requests and costs of their
 * teams, plus their own sandbox. Org admins and viewers read everything (`null`).
 */
export interface Visibility {
	teamIds: string[];
	/** the actor's user id, which selects their own sandbox; null for team-only views */
	userId: string | null;
}

/** The rows the actor may read, or null when the actor reads everything (Org admins and viewers). */
export function visibilityOf(actor: Actor): Visibility | null {
	if (isOrgAdmin(actor.role) || isOrgViewer(actor.role)) return null;
	return { teamIds: actor.teams.map((team) => team.teamId), userId: actor.userId };
}
