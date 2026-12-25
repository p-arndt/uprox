import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 31_536_000],
	['month', 2_592_000],
	['day', 86_400],
	['hour', 3_600],
	['minute', 60]
];

/** "5 min. ago", "in 3 days". Under a minute either way is "just now". */
export function relativeLabel(at: number, now: number): string {
	const seconds = (at - now) / 1000;
	const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'always', style: 'short' });
	for (const [unit, size] of UNITS) {
		if (Math.abs(seconds) >= size) return format.format(Math.trunc(seconds / size), unit);
	}
	return m.time_just_now();
}
