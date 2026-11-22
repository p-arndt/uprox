/**
 * The scope switcher against real SQL: a scope the caller cannot see reads as
 * "All" (so existence never leaks), and a scoped usage or audit query returns
 * only the rows of the scoped project.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { auditLog, user } from '#lib/server/db/schema.ts';
import type { Actor } from '#lib/permissions.ts';
import { createTeam } from '#lib/server/teams.ts';
import { createProject } from '#lib/server/projects.ts';
import { listAuditPage } from '#lib/server/audit-queries.ts';
import { resolveScope } from '#lib/server/scope.ts';
import { orgUsageTotals } from '#lib/server/usage-queries/totals.ts';
import { ORG_ADMIN } from './fixtures.ts';

const MEMBER_ID = '00000000-0000-0000-0000-0000000000d1';
const ALL_TIME = { key: 'custom' as const, start: new Date(0) };
/** cookies that remember nothing: the URL alone decides the scope */
const noCookies = { get: () => undefined, set: () => {} } as unknown as Cookies;

describe('scope (real SQL)', () => {
	let teamA: { id: string; slug: string };
	let teamB: { id: string; slug: string };
	let projectA: string;
	let projectB: string;
	let memberA: Actor;

	beforeEach(async () => {
		await db.delete(auditLog);
		await db
			.insert(user)
			.values([
				{ id: ORG_ADMIN.userId, name: 'Admin', email: 'admin@example.com' },
				{ id: MEMBER_ID, name: 'Member', email: 'scope-member@example.com', role: 'member' }
			])
			.onConflictDoNothing();
		teamA = await createTeam({ name: `Scope A ${crypto.randomUUID()}` });
		teamB = await createTeam({ name: `Scope B ${crypto.randomUUID()}` });
		projectA = (await createProject({ name: `scope-pa-${crypto.randomUUID()}`, teamId: teamA.id }))
			.id;
		projectB = (await createProject({ name: `scope-pb-${crypto.randomUUID()}`, teamId: teamB.id }))
			.id;
		await db.insert(auditLog).values([
			{
				action: 'gateway.chat',
				status: 'ok',
				projectId: projectA,
				teamId: teamA.id,
				costUsd: '1'
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				projectId: projectB,
				teamId: teamB.id,
				costUsd: '2'
			}
		]);
		memberA = {
			userId: MEMBER_ID,
			role: 'member',
			teams: [
				{
					teamId: teamA.id,
					role: 'member',
					membersCanCreateTokens: true,
					membersCanManageProjects: false
				}
			]
		};
	});

	it('resolveScope reads a team or project outside the caller as All', async () => {
		const other = await resolveScope(
			new URL(`https://uprox.test/app?team=${teamB.slug}&project=${projectB}`),
			noCookies,
			memberA
		);
		expect(other).toEqual({ teamId: null, projectId: null, environmentId: null });

		// a project of another team does not survive a team the caller can see
		const mixed = await resolveScope(
			new URL(`https://uprox.test/app?team=${teamA.slug}&project=${projectB}`),
			noCookies,
			memberA
		);
		expect(mixed).toEqual({ teamId: teamA.id, projectId: null, environmentId: null });

		const visible = await resolveScope(
			new URL(`https://uprox.test/app?team=${teamA.slug}&project=${projectA}`),
			noCookies,
			memberA
		);
		expect(visible).toEqual({ teamId: teamA.id, projectId: projectA, environmentId: null });

		const admin = await resolveScope(
			new URL(`https://uprox.test/app?team=${teamB.slug}`),
			noCookies,
			{ ...ORG_ADMIN, teams: [] }
		);
		expect(admin.teamId).toBe(teamB.id);
	});

	it('scoped usage and audit queries return only the scoped project rows', async () => {
		const totals = await orgUsageTotals(ALL_TIME, { visible: null, projectId: projectA });
		expect(totals.requests).toBe(1);
		expect(totals.costUsd).toBe(1);

		const audit = await listAuditPage({}, null, undefined, { projectId: projectA });
		expect(audit.entries.map((e) => e.projectName)).toEqual([expect.stringMatching(/^scope-pa-/)]);

		const byTeam = await listAuditPage({}, null, undefined, { teamId: teamB.id });
		expect(byTeam.entries.map((e) => e.projectName)).toEqual([expect.stringMatching(/^scope-pb-/)]);
	});
});
