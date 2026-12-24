/** The levels above a project's tokens or above a project, for the limits editor. */
import { onlyLimits } from '$lib/features/limits/limit-draft';
import type { ParentLimits } from '$lib/features/limits/limit-text';
import type { Access } from '$lib/server/access';
import type { ProjectView } from '$lib/server/projects';
import { getSettings } from '$lib/server/settings';
import { listTeams } from '$lib/server/teams';

export interface ParentLookup {
	ofProject(project: ProjectView): ParentLimits[];
	/** the project itself comes last */
	ofToken(project: ProjectView): ParentLimits[];
}

/** Loads the upper levels once, so a list of projects costs two queries. */
export async function parentLookup(access: Access): Promise<ParentLookup> {
	const [settings, teams] = await Promise.all([getSettings(), listTeams(access)]);
	// whoever sees only a part of the installation is not told what applies to all of it
	const organization: ParentLimits = {
		level: 'organization',
		name: 'Organization',
		limits: access.visibility().all ? onlyLimits(settings) : null
	};
	const ofProject = (p: ProjectView): ParentLimits[] => [
		organization,
		{
			level: 'team',
			id: p.teamId,
			name: p.teamName,
			limits: teams.find((t) => t.id === p.teamId)?.limits ?? null
		}
	];
	return {
		ofProject,
		ofToken: (p) => [
			...ofProject(p),
			{ level: 'project', id: p.id, name: p.name, limits: p.limits }
		]
	};
}
