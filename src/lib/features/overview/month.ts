/** The calendar behind budgets, in words. */

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** When a used-up budget opens again, inside a sentence. */
export function resetLabel(window: 'daily' | 'monthly', now = new Date()): string {
	if (window === 'daily') return '00:00 UTC';
	const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
	return `${day.format(next)}, 00:00 UTC`;
}
