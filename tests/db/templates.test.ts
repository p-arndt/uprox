import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { createTemplate, knownModelIds, templateNameTaken } from '#lib/server/templates.ts';
import { invalidatePriceCache } from '#lib/server/pricing.ts';

describe('templates (real SQL)', () => {
	beforeEach(async () => {
		await db.execute(sql`delete from template`);
	});

	it('treats template names as taken case-insensitively, except for the template itself', async () => {
		const row = await createTemplate({ name: 'Standard' });

		expect(await templateNameTaken('standard')).toBe(true);
		expect(await templateNameTaken('  STANDARD ')).toBe(true);
		expect(await templateNameTaken('Standard', row!.id)).toBe(false);
		expect(await templateNameTaken('Premium')).toBe(false);
	});

	it('lists known model ids from the effective price map', async () => {
		await db.execute(sql`delete from model_price`);
		await db.execute(sql`
			insert into model_price (model, is_default, input_per_mtok, output_per_mtok)
			values ('zeta-model', true, 1, 1), ('Alpha-Model', true, 1, 1)
		`);
		invalidatePriceCache();

		expect(await knownModelIds()).toEqual(['alpha-model', 'zeta-model']);
	});
});
