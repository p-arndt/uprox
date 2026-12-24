/** One page of the audit log, in the shape the page shows. */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Access } from '#lib/server/access.ts';
import { listAudit, type AuditRow } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { project, providerConnection, team, token, user } from '#lib/server/db/schema.ts';
import { isId } from '#lib/server/input.ts';
import { getProvider } from '#lib/server/providers.ts';
import { hierarchy } from '#lib/server/teams.ts';
import { sinceOf, type AuditView } from './audit-filter';
import { auditDetails, auditSentence, type AuditSentence } from './audit-text';

export interface AuditItem {
	id: string;
	createdAt: string;
	/** null = uprox itself */
	actor: string | null;
	what: AuditSentence;
	/** the target's page, while the target exists */
	href: string | null;
	details: string | null;
	ip: string | null;
}

export interface AuditPage {
	items: AuditItem[];
	nextCursor: string | null;
}

type Target = 'token' | 'project' | 'team' | 'member' | 'connection';

/** Which of the ids still have a page. The pages check the reader's rights themselves. */
async function existing(type: Target, ids: string[]): Promise<{ id: string }[]> {
	switch (type) {
		case 'token':
			return db
				.select({ id: token.id })
				.from(token)
				.innerJoin(project, eq(project.id, token.projectId))
				.where(and(inArray(token.id, ids), isNull(project.deletedAt)));
		case 'project':
			return db
				.select({ id: project.id })
				.from(project)
				.where(and(inArray(project.id, ids), isNull(project.deletedAt)));
		case 'team':
			return db
				.select({ id: team.id })
				.from(team)
				.where(and(inArray(team.id, ids), isNull(team.deletedAt)));
		case 'member':
			return db.select({ id: user.id }).from(user).where(inArray(user.id, ids));
		default:
			return db
				.select({ id: providerConnection.id })
				.from(providerConnection)
				.where(inArray(providerConnection.id, ids));
	}
}

const PATHS: Record<Target, (id: string) => string> = {
	token: (id) => `/app/tokens/${id}`,
	project: (id) => `/app/projects/${id}`,
	team: (id) => `/app/teams/${id}`,
	member: (id) => `/app/members/${id}`,
	connection: () => '/app/connections'
};

async function links(access: Access, rows: AuditRow[]): Promise<Map<string, string>> {
	const types = (Object.keys(PATHS) as Target[]).filter(
		(t) => t !== 'connection' || access.can('connections.write')
	);
	const found = await Promise.all(
		types.map(async (type) => {
			const ids = rows.flatMap((r) =>
				r.targetType === type && isId(r.targetId) ? r.targetId : []
			);
			if (ids.length === 0) return [];
			return (await existing(type, ids)).map((e) => [e.id, PATHS[type](e.id)] as const);
		})
	);
	return new Map(found.flat());
}

export async function auditPage(
	access: Access,
	view: AuditView,
	cursor?: string
): Promise<AuditPage> {
	const [{ entries, nextCursor }, { showTeams }] = await Promise.all([
		listAudit(access, {
			q: view.q || undefined,
			targetType: view.type || undefined,
			since: sinceOf(view.range),
			cursor
		}),
		hierarchy()
	]);
	const hrefs = await links(access, entries);
	return {
		nextCursor,
		items: entries.map((row) => ({
			id: row.id,
			createdAt: row.createdAt.toISOString(),
			actor: row.actorEmail,
			what: auditSentence(row.action, row.targetName, showTeams),
			href: (row.targetId && hrefs.get(row.targetId)) || null,
			// connections are filed with the provider's id as the detail
			details: /^connection\.(create|delete)$/.test(row.action)
				? (getProvider(row.detail ?? '')?.label ?? row.detail)
				: auditDetails(row.action, row.detail, showTeams),
			ip: row.ip
		}))
	};
}
