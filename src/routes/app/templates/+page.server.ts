import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireOrgAdminPage, requirePermission } from '#lib/server/org.ts';
import {
	listTemplates,
	createTemplate,
	deleteTemplate,
	updateTemplate,
	templateNameTaken,
	knownModelIds,
	TEMPLATE_NAME_TAKEN
} from '#lib/server/templates.ts';
import { PROVIDERS } from '#lib/server/providers.ts';
import { parseTemplateForm, unknownModelsWarning } from './template-form.server';

export const load: PageServerLoad = async (event) => {
	await requireOrgAdminPage(event);
	const [templates, modelSuggestions] = await Promise.all([listTemplates(), knownModelIds()]);
	return {
		templates,
		providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label })),
		modelSuggestions
	};
};

export const actions: Actions = {
	create: async (event) => {
		await requirePermission(event, 'templates:manage');
		const data = await event.request.formData();
		const parsed = parseTemplateForm(data, await knownModelIds());
		if (!parsed.ok) return fail(400, { action: 'create' as const, message: parsed.message });
		if (await templateNameTaken(parsed.name)) {
			return fail(409, { action: 'create' as const, message: TEMPLATE_NAME_TAKEN });
		}

		await createTemplate({ name: parsed.name, ...parsed.fields });
		return {
			action: 'create' as const,
			success: true,
			warning: unknownModelsWarning(parsed.unknownModels)
		};
	},
	update: async (event) => {
		await requirePermission(event, 'templates:manage');
		const data = await event.request.formData();
		const id = data.get('id')?.toString();
		if (!id) return fail(400, { action: 'update' as const, message: 'Missing id' });
		const parsed = parseTemplateForm(data, await knownModelIds());
		if (!parsed.ok) return fail(400, { action: 'update' as const, message: parsed.message });
		if (await templateNameTaken(parsed.name, id)) {
			return fail(409, { action: 'update' as const, message: TEMPLATE_NAME_TAKEN });
		}

		const row = await updateTemplate(id, { name: parsed.name, ...parsed.fields });
		if (!row) return fail(404, { action: 'update' as const, message: 'Template not found' });
		return {
			action: 'update' as const,
			success: true,
			warning: unknownModelsWarning(parsed.unknownModels)
		};
	},
	delete: async (event) => {
		const { userId } = await requirePermission(event, 'templates:manage');
		const data = await event.request.formData();
		const id = data.get('id')?.toString();
		if (!id || !(await deleteTemplate(userId, id))) {
			return fail(404, { action: 'delete' as const, message: 'Template not found' });
		}
		return { action: 'delete' as const, success: true };
	}
};
