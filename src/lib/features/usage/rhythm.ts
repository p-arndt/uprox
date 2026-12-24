/** When traffic comes in: the week as 7 by 24 hours, in the reader's own time zone. */
import { metricValue, type UsageMetric } from './metric';
import type { RhythmCell } from './types';

export const WEEKDAYS = [
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday',
	'Sunday'
] as const;

/** The time zone the reader's browser reported; the server falls back to UTC without it. */
export const TIME_ZONE_COOKIE = 'uprox_tz';

/** values[weekday][hour], Monday first, with zeros for the quiet hours. */
export function weekGrid(cells: readonly RhythmCell[], metric: UsageMetric): number[][] {
	const grid = WEEKDAYS.map(() => Array<number>(24).fill(0));
	for (const cell of cells) {
		const day = grid[cell.weekday];
		if (day) day[cell.hour] = metricValue(cell, metric);
	}
	return grid;
}

export interface WeekPeaks {
	/** the busiest hour of the week */
	slot: { weekday: number; hour: number };
	weekday: number;
	/** the busiest time of day over all weekdays */
	hour: number;
	/** what Saturday and Sunday contribute, 0 to 1 */
	weekendShare: number;
}

const indexOfMax = (values: readonly number[]) => values.indexOf(Math.max(...values));
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Null when the week is empty. */
export function weekPeaks(grid: readonly (readonly number[])[]): WeekPeaks | null {
	const days = grid.map(sum);
	const total = sum(days);
	if (total <= 0) return null;
	const flat = grid.flat();
	const slot = indexOfMax(flat);
	const hours = Array.from({ length: 24 }, (_, hour) => sum(grid.map((day) => day[hour] ?? 0)));
	return {
		slot: { weekday: Math.floor(slot / 24), hour: slot % 24 },
		weekday: indexOfMax(days),
		hour: indexOfMax(hours),
		weekendShare: sum(days.slice(5)) / total
	};
}

const clock = (hour: number) => `${String(hour % 24).padStart(2, '0')}:00`;

/** "14:00 to 15:00" */
export const hourSpan = (hour: number) => `${clock(hour)} to ${clock(hour + 1)}`;
