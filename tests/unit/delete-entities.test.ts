import { beforeEach, describe, expect, it, vi } from 'vitest';

// db.delete(...).where(...).returning(...) resolves to `deletedRows`.
let deletedRows: Record<string, unknown>[] = [];
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		delete: () => ({
			where: () => ({ returning: () => Promise.resolve(deletedRows) })
		})
	}
}));

const audit = vi.fn<(entry: unknown) => Promise<string | null>>(() => Promise.resolve('audit-id'));
vi.mock('#lib/server/audit.ts', () => ({ audit: (entry: unknown) => audit(entry) }));

import { deleteProviderSecret } from '#lib/server/provider-secrets.ts';
import { deleteTemplate } from '#lib/server/templates.ts';

beforeEach(() => {
	deletedRows = [];
	audit.mockClear();
});

describe('deleteProviderSecret', () => {
	it('audits the deletion and reports it', async () => {
		deletedRows = [{ provider: 'azure', label: 'West Europe' }];

		expect(await deleteProviderSecret('user-1', 'secret-1')).toBe(true);
		expect(audit).toHaveBeenCalledWith({
			action: 'provider.delete',
			status: 'ok',
			actorUserId: 'user-1',
			provider: 'azure',
			detail: 'West Europe'
		});
	});

	it('falls back to the provider id when the secret has no label', async () => {
		deletedRows = [{ provider: 'openai', label: null }];

		await deleteProviderSecret('user-1', 'secret-1');
		expect(audit).toHaveBeenCalledWith(expect.objectContaining({ detail: 'openai' }));
	});

	it('returns false and audits nothing for an unknown id', async () => {
		expect(await deleteProviderSecret('user-1', 'missing')).toBe(false);
		expect(audit).not.toHaveBeenCalled();
	});
});

describe('deleteTemplate', () => {
	it('audits the deletion and reports it', async () => {
		deletedRows = [{ name: 'Strict' }];

		expect(await deleteTemplate('user-1', 'template-1')).toBe(true);
		expect(audit).toHaveBeenCalledWith({
			action: 'template.delete',
			status: 'ok',
			actorUserId: 'user-1',
			detail: 'Strict'
		});
	});

	it('returns false and audits nothing for an unknown id', async () => {
		expect(await deleteTemplate('user-1', 'missing')).toBe(false);
		expect(audit).not.toHaveBeenCalled();
	});
});
