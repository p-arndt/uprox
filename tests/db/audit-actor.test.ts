import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, user } from '#lib/server/db/schema.ts';
import { audit } from '#lib/server/audit.ts';
import { createTemplate, deleteTemplate } from '#lib/server/templates.ts';

describe('audit actor (real SQL)', () => {
	let adminId: string;

	beforeEach(async () => {
		adminId = crypto.randomUUID();
		await db
			.insert(user)
			.values({ id: adminId, name: 'Admin', email: `actor-${adminId}@example.com`, role: 'owner' });
	});

	it('records the signed-in user on an admin action', async () => {
		const template = await createTemplate({ name: 'actor-test' });
		if (!template) throw new Error('template insert returned no row');
		expect(await deleteTemplate(adminId, template.id)).toBe(true);

		const [row] = await db
			.select({ actorUserId: auditLog.actorUserId })
			.from(auditLog)
			.where(eq(auditLog.action, 'template.delete'));
		expect(row?.actorUserId).toBe(adminId);
	});

	it('leaves gateway and system rows without an actor', async () => {
		await audit({ action: 'gateway.chat', status: 'ok' });

		const [row] = await db
			.select({ actorUserId: auditLog.actorUserId })
			.from(auditLog)
			.where(eq(auditLog.action, 'gateway.chat'));
		expect(row?.actorUserId).toBeNull();
	});
});
