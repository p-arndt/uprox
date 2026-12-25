/** The calendar behind budgets, in words. */
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

/** When a used-up budget opens again, inside a sentence. */
export function resetLabel(window: 'daily' | 'monthly', now = new Date()): string {
	if (window === 'daily') return m.budget_reset_daily();
	const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
	const date = new Intl.DateTimeFormat(getLocale(), {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	}).format(next);
	return m.budget_reset_monthly({ date });
}
