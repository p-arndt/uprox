import { beforeAll, describe, expect, it } from 'vitest';
import { ORGANIZATION } from '#lib/permissions.ts';
import { db } from '#lib/server/db/index.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import { listAudit } from '#lib/server/audit.ts';
import { listProjects } from '#lib/server/projects.ts';
import { hierarchy, listTeams } from '#lib/server/teams.ts';
import { person, seedHierarchy, type Hierarchy } from '../setup/console';

let h: Hierarchy;
beforeAll(async () => {
	h = await seedHierarchy();
});

describe('visibility', () => {
	it('is unrestricted for an organization role', async () => {
		const { access } = await person(['viewer', ORGANIZATION]);
		expect(access.visibility()).toEqual({ all: true });
	});

	it('covers a team as a whole, and a single project without its team', async () => {
		const { access } = await person(['viewer', h.scope.teamA], ['developer', h.scope.b1]);
		expect(access.visibility()).toEqual({ all: false, teamIds: [h.teamA], projectIds: [h.b1] });
		expect(access.visibility('tokens.write.own')).toEqual({
			all: false,
			teamIds: [],
			projectIds: [h.b1]
		});
		expect((await listProjects(access)).map((p) => p.name)).toEqual(['A1', 'A2', 'B1']);
	});

	it('is empty without a role', async () => {
		const { access } = await person();
		expect(access.hasAccess).toBe(false);
		expect(access.visibility()).toEqual({ all: false, teamIds: [], projectIds: [] });
		expect(await listProjects(access)).toEqual([]);
		expect(await listTeams(access)).toEqual([]);
	});
});

it('lists the team of a single visible project without its limits', async () => {
	const { access } = await person(['viewer', h.scope.b1]);
	expect(await listTeams(access)).toMatchObject([{ id: h.teamB, projectCount: 1, limits: null }]);
	expect((await listProjects(access)).map((p) => p.id)).toEqual([h.b1]);
	expect(await hierarchy()).toEqual({ showTeams: true, showProjects: true });
});

it('require throws a 403', async () => {
	const { access } = await person(['viewer', h.scope.a1]);
	expect(() => access.require('tokens.write.own', h.scope.a1)).toThrow(
		expect.objectContaining({ status: 403 })
	);
});

describe('audit log', () => {
	beforeAll(async () => {
		await db.delete(auditLog);
		const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s));
		await db.insert(auditLog).values([
			{ action: 'settings.update', targetType: 'settings', createdAt: at(1) },
			{ action: 'team.update', targetType: 'team', teamId: h.teamA, createdAt: at(2) },
			{
				action: 'token.create',
				targetType: 'token',
				targetName: '50% bot',
				teamId: h.teamA,
				projectId: h.a1,
				createdAt: at(3)
			},
			{
				action: 'token.revoke',
				targetType: 'token',
				teamId: h.teamB,
				projectId: h.b1,
				createdAt: at(4)
			}
		]);
	});
	const actions = async (access: Parameters<typeof listAudit>[0], ...rest: [object?, number?]) =>
		(await listAudit(access, ...rest)).entries.map((e) => e.action);

	it('shows each reader their scope only', async () => {
		const org = await person(['admin', ORGANIZATION]);
		const team = await person(['admin', h.scope.teamA]);
		const project = await person(['admin', h.scope.a1]);
		const nobody = await person();
		const reader = await person(['viewer', ORGANIZATION]);
		expect(await actions(reader.access)).toEqual([]);
		expect(await actions(org.access)).toHaveLength(4);
		expect(await actions(team.access)).toEqual(['token.create', 'team.update']);
		expect(await actions(project.access)).toEqual(['token.create']);
		expect(await actions(nobody.access)).toEqual([]);
	});

	it('pages without gaps and searches literally', async () => {
		const { access } = await person(['admin', ORGANIZATION]);
		const first = await listAudit(access, {}, 3);
		expect(first.entries).toHaveLength(3);
		const second = await listAudit(access, { cursor: first.nextCursor! }, 3);
		expect(second.entries.map((e) => e.action)).toEqual(['settings.update']);
		expect(second.nextCursor).toBeNull();
		expect(await actions(access, { q: '50%' })).toEqual(['token.create']);
		expect(await actions(access, { q: '5%b' })).toEqual([]);
	});
});
