import { describe, expect, it } from 'vitest';
import {
	accessText,
	budgetShort,
	rateShort,
	templatesSummary
} from '../../src/routes/app/templates/template-display';
import {
	parseTemplateForm,
	unknownModelsWarning
} from '../../src/routes/app/templates/template-form.server';

function form(entries: [string, string][]): FormData {
	const fd = new FormData();
	for (const [k, v] of entries) fd.append(k, v);
	return fd;
}

describe('template display text', () => {
	it('summarizes the page', () => {
		expect(templatesSummary(2)).toBe('2 templates');
		expect(templatesSummary(1)).toBe('1 template');
		expect(templatesSummary(0)).toBe('0 templates');
	});

	it('shows limits compactly, with a dash for unlimited', () => {
		expect(rateShort(0)).toBe('—');
		expect(rateShort(60)).toBe('60/min');
		expect(budgetShort('0', 0)).toBe('—');
		expect(budgetShort(5, '50')).toBe('$5/day · $50/mo');
	});

	it('describes what a template allows, with "any" for empty lists', () => {
		expect(accessText([], [])).toBe('any provider · any model');
		expect(accessText(['openai'], ['gpt-4o*'])).toBe('openai · gpt-4o*');
	});
});

describe('parseTemplateForm', () => {
	const known = ['gpt-4o', 'claude-sonnet-4-6'];

	it('requires a name', () => {
		expect(parseTemplateForm(form([['name', '  ']]), known)).toEqual({
			ok: false,
			message: 'Name is required'
		});
	});

	it('stores blank rate and budgets as 0 but keeps a blank cache as the instance default', () => {
		const parsed = parseTemplateForm(
			form([
				['name', ' Std '],
				['rateLimitPerMinute', ''],
				['dailyBudgetUsd', ''],
				['monthlyBudgetUsd', ''],
				['cacheTtlSeconds', '']
			]),
			known
		);
		expect(parsed).toMatchObject({
			ok: true,
			name: 'Std',
			fields: {
				allowedProviders: [],
				allowedModels: [],
				rateLimitPerMinute: 0,
				dailyBudgetUsd: 0,
				monthlyBudgetUsd: 0,
				cacheTtlSeconds: null
			},
			unknownModels: []
		});
	});

	it('rejects a model pattern with * before the end', () => {
		const parsed = parseTemplateForm(
			form([
				['name', 'p'],
				['allowedModels', 'gpt-4o, gpt-*-mini']
			]),
			known
		);
		expect(parsed.ok).toBe(false);
		expect(!parsed.ok && parsed.message).toContain('gpt-*-mini');
	});

	it('flags patterns that match no known model without rejecting them', () => {
		const parsed = parseTemplateForm(
			form([
				['name', 'p'],
				['allowedModels', 'gpt-4o*, gtp-4o, my-deployment']
			]),
			known
		);
		expect(parsed.ok && parsed.unknownModels).toEqual(['gtp-4o', 'my-deployment']);
		expect(unknownModelsWarning(['gtp-4o'])).toContain('“gtp-4o”');
		expect(unknownModelsWarning([])).toBeUndefined();
	});
});
