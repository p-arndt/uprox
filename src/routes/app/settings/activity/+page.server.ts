import type { PageServerLoad } from './$types';
import { desc, eq, notLike } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken, project, user } from '#lib/server/db/schema.ts';
import { actionLabel } from '#lib/audit-view.ts';

const PAGE_SIZE = 50;

// The admin trail: every audit row that is not gateway traffic. Gateway rows
// stay on the Requests page. Settings are org-admin-only, so the layout's guard
// already covers this page.
export const load: PageServerLoad = async (event) => {
	const requested = Number(event.url.searchParams.get('page'));
	const page = Number.isInteger(requested) && requested > 1 ? requested : 1;

	// one extra row tells whether a next page exists
	const rows = await db
		.select({
			id: auditLog.id,
			action: auditLog.action,
			detail: auditLog.detail,
			projectName: project.name,
			tokenName: machineToken.name,
			actorName: user.name,
			actorEmail: user.email,
			createdAt: auditLog.createdAt
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.leftJoin(machineToken, eq(machineToken.id, auditLog.tokenId))
		.leftJoin(user, eq(user.id, auditLog.actorUserId))
		.where(notLike(auditLog.action, 'gateway.%'))
		.orderBy(desc(auditLog.createdAt), desc(auditLog.id))
		.limit(PAGE_SIZE + 1)
		.offset((page - 1) * PAGE_SIZE);

	const entries = rows.slice(0, PAGE_SIZE).map((row) => ({
		id: row.id,
		label: actionLabel(row.action),
		// null for system work; removing a user nulls their rows, so they read as system too
		actor: row.actorName ? { name: row.actorName, email: row.actorEmail } : null,
		// rows carry the names they touched; a deleted token keeps its audit detail
		target: [row.projectName, row.tokenName ?? row.detail].filter(Boolean).join(' · ') || '—',
		createdAt: row.createdAt
	}));

	return { entries, page, hasNext: rows.length > PAGE_SIZE };
};
