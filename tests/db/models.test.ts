import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, providerSecret } from '#lib/server/db/schema.ts';
import { createProject } from '#lib/server/projects.ts';
import { createOrgModelPrice, invalidatePriceCache } from '#lib/server/pricing.ts';
import { loadModelCatalog, projectUsageFor } from '#lib/server/models.ts';
import { defaultTeamId } from './fixtures.ts';
import type { Visibility } from '#lib/permissions.ts';

const ADMIN: Visibility | null = null;

describe('loadModelCatalog (real SQL)', () => {
	let projectA: string;
	let projectB: string;

	beforeEach(async () => {
		await db.delete(auditLog);
		await db.delete(providerSecret);
		await db.execute(sql`delete from model_price where is_default = false`);
		invalidatePriceCache();

		const teamId = await defaultTeamId();
		projectA = (await createProject({ teamId, name: `models-a-${crypto.randomUUID()}` }))!.id;
		projectB = (await createProject({ teamId, name: `models-b-${crypto.randomUUID()}` }))!.id;

		await createOrgModelPrice({
			model: 'mdl-catalog',
			provider: 'openai',
			inputPerMtok: 1,
			outputPerMtok: 2
		});
		await createOrgModelPrice({ model: 'mdl-other', inputPerMtok: 5, outputPerMtok: 5 });
		await db.insert(providerSecret).values({ provider: 'openai', encryptedSecret: 'iv:tag:ct' });

		await db.insert(auditLog).values([
			// a dated name counts toward its catalog prefix
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-catalog-2026-01-01',
				projectId: projectA,
				costUsd: '0.5'
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-catalog',
				projectId: projectA,
				costUsd: '0.1'
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-catalog',
				projectId: projectB,
				costUsd: '0.25'
			},
			// last month: outside the window
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-catalog',
				projectId: projectA,
				costUsd: '9',
				createdAt: sql`now() - interval '40 days'`
			},
			// not gateway traffic
			{
				action: 'token.create',
				status: 'ok',
				model: 'mdl-catalog',
				projectId: projectA,
				costUsd: '7'
			}
		]);
	});

	it("attributes this month's traffic by prefix and reports key availability", async () => {
		const { models } = await loadModelCatalog(ADMIN);

		const catalog = models.find((m) => m.model === 'mdl-catalog')!;
		expect(catalog).toMatchObject({
			providerId: 'openai',
			hasKey: true,
			requests: 3
		});
		expect(catalog.spend).toBeCloseTo(0.85);

		const other = models.find((m) => m.model === 'mdl-other')!;
		expect(other).toMatchObject({ providerId: null, hasKey: false, requests: 0, spend: 0 });
		expect(other.source).toBe('custom');
	});

	it("lists this month's traffic that matches no price row as unpriced", async () => {
		await db.insert(auditLog).values([
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-ghost',
				projectId: projectA,
				costUsd: '0.2'
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'MDL-GHOST',
				projectId: projectB,
				costUsd: '0.1'
			},
			// a priced model is never unpriced, and last month's ghost traffic is out of scope
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-catalog',
				projectId: projectA,
				costUsd: '1'
			},
			{
				action: 'gateway.chat',
				status: 'ok',
				model: 'mdl-ghost',
				projectId: projectA,
				costUsd: '5',
				createdAt: sql`now() - interval '40 days'`
			}
		]);

		const { unpriced } = await loadModelCatalog(ADMIN);
		expect(unpriced).toHaveLength(1);
		// names differing only in case are one model, so the case of the first spelling is not asserted
		expect(unpriced[0]).toMatchObject({ providerId: null, requests: 2 });
		expect(unpriced[0]!.model.toLowerCase()).toBe('mdl-ghost');
		expect(unpriced[0]!.spend).toBeCloseTo(0.3);
	});

	it('narrows the same rows by scope and hides traffic the caller cannot see', async () => {
		const { models, lines } = await loadModelCatalog(ADMIN, { projectId: projectA });
		const narrowed = models.find((m) => m.model === 'mdl-catalog')!;
		expect(narrowed.requests).toBe(2);
		expect(narrowed.spend).toBeCloseTo(0.6);

		const stranger: Visibility = { teamIds: [], userId: null };
		const hidden = await loadModelCatalog(stranger);
		expect(hidden.models.find((m) => m.model === 'mdl-catalog')).toMatchObject({
			requests: 0,
			spend: 0
		});

		const byProject = projectUsageFor(lines, 'mdl-catalog');
		expect(byProject.map((p) => [p.projectId, p.requests])).toEqual([[projectA, 2]]);
	});
});
