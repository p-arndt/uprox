/**
 * Linear month-end projection: the month-to-date pace, extended over the whole
 * month. Today counts as an elapsed day, so the first day of the month already
 * yields a finite projection instead of dividing by zero.
 */
export function forecastMonthEnd(
	monthToDateUsd: number,
	elapsedDays: number,
	daysInMonth: number
): number {
	if (monthToDateUsd <= 0 || elapsedDays <= 0 || daysInMonth <= 0) return 0;
	return (monthToDateUsd / elapsedDays) * daysInMonth;
}
