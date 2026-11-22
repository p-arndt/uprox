/**
 * A member of team A must not see team B's projects, tokens, requests or costs,
 * through any list or aggregate, and an entity in team B reads as absent (a 404 for
 * the caller). Org admins (visible = null) see both teams.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { auditLog, user } from '#lib/server/db/schema.ts';
import type { Actor } from '#lib/permissions.ts';
import { createTeam } from '#lib/server/teams.ts';
import { createProject, getProject, listProjects } from '#lib/server/projects.ts';
import {
	createToken,
	getToken,
	listTokens,
	resolveTokenTarget,
	TokenTargetError
} from '#lib/server/tokens-admin.ts';
import { getTeam } from '#lib/server/teams.ts';
import { listAuditPage } from '#lib/server/audit-queries.ts';
import { orgUsageByProject } from '#lib/server/usage-queries/breakdowns.ts';
import { orgUsageTotals } from '#lib/server/usage-queries/totals.ts';
import { ORG_ADMIN } from './fixtures.ts';

const MEMBER_ID = '00000000-0000-0000-0000-0000000000b1';
const ALL_TIME = { key: 'custom' as const, start: new Date(0) };
/** a team-only view: no sandbox rows */
const teams = (...teamIds: string[]) => ({ teamIds, userId: null });

describe('team visibility (real SQL)', () => {
	let teamA: string;
	let teamB: string;
	let projectA: string;
	let projectB: string;
	let tokenB: string;
	let memberA: Actor;

	beforeEach(async () => {
		await db.delete(auditLog);
		await db
			.insert(user)
			.values([
				{ id: ORG_ADMIN.userId, name: 'Admin', email: 'admin@example.com' },
				{ id: MEMBER_ID, name: 'Member', email: 'member@example.com', role: 'member' }
			])
			.onConflictDoNothing();
		teamA = (await createTeam({ name: 'Team A' })).id;
		teamB = (await createTeam({ name: 'Team B' })).id;
		projectA = (await createProject({ name: `pa-${crypto.randomUUID()}`, teamId: teamA })).id;
		projectB = (await createProject({ name: `pb-${crypto.randomUUID()}`, teamId: teamB })).id;
		tokenB = (await createToken(ORG_ADMIN, { projectId: projectB, name: 'tok-b' })).token.id;
		await createToken(ORG_ADMIN, { projectId: projectA, name: 'tok-a' });
		await db.insert(auditLog).values([
			{ action: 'gateway.chat', status: 'ok', projectId: projectA, teamId: teamA, costUsd: '1' },
			{ action: 'gateway.chat', status: 'ok', projectId: projectB, teamId: teamB, costUsd: '2' }
		]);
		memberA = {
			userId: MEMBER_ID,
			role: 'member',
			teams: [
				{
					teamId: teamA,
					role: 'member',
					membersCanCreateTokens: true,
					membersCanManageProjects: false
				}
			]
		};
	});

	it('lists only the visible team in projects, tokens and the audit log', async () => {
		expect((await listProjects(teams(teamA))).map((p) => p.id)).toEqual([projectA]);
		expect((await listTokens(teams(teamA))).map((t) => t.projectId)).toEqual([projectA]);
		const audit = await listAuditPage({}, teams(teamA));
		expect(audit.entries.length).toBeGreaterThan(0);
		expect(audit.entries.some((e) => e.projectName?.startsWith('pb-'))).toBe(false);
		expect(audit.entries.some((e) => e.projectName?.startsWith('pa-'))).toBe(true);
	});

	it('sums usage and costs for the visible team only', async () => {
		expect((await orgUsageTotals(ALL_TIME, { visible: teams(teamA) })).requests).toBe(1);
		expect((await orgUsageTotals(ALL_TIME, { visible: null })).requests).toBe(2);
		const byProject = await orgUsageByProject(ALL_TIME, teams(teamA));
		expect(byProject.map((p) => p.projectId)).toEqual([projectA]);
	});

	it("reads another team's project, token and team as absent, and refuses a token there", async () => {
		expect(await getProject(projectB, teams(teamA))).toBeNull();
		expect(await getToken(tokenB, teams(teamA))).toBeNull();
		expect(await getTeam(teamB, teams(teamA))).toBeNull();
		const refused = resolveTokenTarget(memberA, { projectId: projectB });
		await expect(refused).rejects.toBeInstanceOf(TokenTargetError);
		await expect(refused).rejects.toMatchObject({ reason: 'not-found' });
		expect(await getProject(projectB, null)).not.toBeNull();
	});

	it('shows nothing to a caller with no teams', async () => {
		expect(await listProjects(teams())).toEqual([]);
		expect(await listTokens(teams())).toEqual([]);
	});
});
