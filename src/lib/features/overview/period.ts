/**
 * Calendar arithmetic for the overview, in UTC like the rest of the usage windows
 * and the budget enforcement (see budget.ts). Pure: `now` is always passed in.
 */

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` for the UTC day containing `date`. */
export function utcDayKey(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export interface MonthPeriod {
	/** inclusive start of the current UTC month */
	monthStart: Date;
	/** first day of the next month, the exclusive end of the current month */
	nextMonthStart: Date;
	monthStartKey: string;
	monthEndKey: string;
	daysInMonth: number;
	/** days of the current month up to and including today */
	elapsedDays: number;
	/** `YYYY-MM-DD` for each elapsed day, oldest first */
	dayKeys: string[];
	/** start of the previous month */
	previousStart: Date;
	/**
	 * exclusive end of the comparison window: the same number of days from the
	 * start of the previous month, clamped to that month's length
	 */
	previousEnd: Date;
}

export function monthPeriod(now: Date): MonthPeriod {
	const year = now.getUTCFullYear();
	const month = now.getUTCMonth();
	const monthStart = new Date(Date.UTC(year, month, 1));
	const nextMonthStart = new Date(Date.UTC(year, month + 1, 1));
	const previousStart = new Date(Date.UTC(year, month - 1, 1));
	const daysInMonth = Math.round((nextMonthStart.getTime() - monthStart.getTime()) / DAY_MS);
	const daysInPreviousMonth = Math.round((monthStart.getTime() - previousStart.getTime()) / DAY_MS);
	const elapsedDays = now.getUTCDate();
	const previousDays = Math.min(elapsedDays, daysInPreviousMonth);

	return {
		monthStart,
		nextMonthStart,
		monthStartKey: utcDayKey(monthStart),
		monthEndKey: utcDayKey(nextMonthStart),
		daysInMonth,
		elapsedDays,
		dayKeys: Array.from({ length: elapsedDays }, (_, i) =>
			utcDayKey(new Date(Date.UTC(year, month, i + 1)))
		),
		previousStart,
		previousEnd: new Date(previousStart.getTime() + previousDays * DAY_MS)
	};
}

/** Start of the UTC day `days` days ago, counting today as the first of them. */
export function trailingDaysStart(now: Date, days: number): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)));
}
