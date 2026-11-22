/** Text for the template table and dialogs. */
import { formatBudget } from '#lib/format.ts';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "2 templates", the page's mono meta line. */
export function templatesSummary(templates: number): string {
	return plural(templates, 'template');
}

/** The table's rate cell: "60/min", or an em dash when unlimited. */
export function rateShort(perMinute: number): string {
	return perMinute > 0 ? `${perMinute}/min` : '—';
}

/** The table's budget cell: "$5/day · $50/mo", or an em dash when unlimited. */
export function budgetShort(daily: string | number, monthly: string | number): string {
	const b = formatBudget(daily, monthly);
	return b === 'No budget' ? '—' : b;
}

/** The table's access cell: which providers and models the template allows. */
export function accessText(providers: string[], models: string[]): string {
	const who = providers.length === 0 ? 'any provider' : providers.join(', ');
	const what = models.length === 0 ? 'any model' : models.join(', ');
	return `${who} · ${what}`;
}

/** The delete confirmation: copies made from a template are not affected. */
export const DELETE_TEMPLATE_DESCRIPTION =
	'Projects, environments, teams and tokens keep the values they copied from it. This can’t be undone.';
