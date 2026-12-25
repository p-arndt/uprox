import { getLocale } from '#lib/paraglide/runtime.js';

/**
 * The one formatter for date ranges on the usage pages: the range picker's button, the line
 * above the figures and the comparisons all read the same way. Dates follow the reader's
 * language; figures stay in the format of en-US (see format.ts).
 *
 * Everything is formatted in UTC: the windows are UTC-aligned (see range.ts), and
 * rendering them in local time would shift a "Jan 1 – Jan 31" custom range to
 * "Dec 31 – Jan 30" for anyone west of Greenwich.
 */

const DAY_MS = 86_400_000;

function parseYmd(value: string): Date | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!m) return null;
	return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

/** A span from `start` to `end`, both included. The year is written unless it is this one. */
function formatSpan(start: Date, end: Date, now: Date, time?: Intl.DateTimeFormatOptions): string {
	const thisYear = now.getUTCFullYear();
	const obvious = start.getUTCFullYear() === thisYear && end.getUTCFullYear() === thisYear;
	const f = new Intl.DateTimeFormat(getLocale(), {
		month: 'short',
		day: 'numeric',
		year: obvious ? undefined : 'numeric',
		timeZone: 'UTC',
		...time
	});
	return start.getTime() === end.getTime() ? f.format(start) : f.formatRange(start, end);
}

/**
 * An inclusive span of calendar days (`YYYY-MM-DD`), e.g. "Jan 1 – 31".
 * Falls back to the raw strings when either bound is malformed, so a hand-edited
 * URL still renders something recognisable.
 */
export function formatDayRange(from: string, to: string, now = new Date()): string {
	const start = parseYmd(from);
	const end = parseYmd(to);
	return start && end ? formatSpan(start, end, now) : `${from} – ${to}`;
}

/** The first and the last calendar day a window touches; its end is exclusive. */
export function windowDays(startIso: string, endIso: string): [Date, Date] {
	const day = (ms: number) => new Date(Math.floor(ms / DAY_MS) * DAY_MS);
	const start = Date.parse(startIso);
	return [day(start), day(Math.max(start, Date.parse(endIso) - 1))];
}

/**
 * A resolved window given as ISO instants with an exclusive end. It reads as calendar days.
 * Only a short window that starts or ends within a day needs the time to say which hours it was.
 */
export function formatWindow(startIso: string, endIso: string, now = new Date()): string {
	const start = Date.parse(startIso);
	const end = Date.parse(endIso);
	if (Number.isNaN(start) || Number.isNaN(end)) return '';
	const wholeDays = start % DAY_MS === 0 && end % DAY_MS === 0;
	if (wholeDays || end - start > 2 * DAY_MS) {
		return formatSpan(...windowDays(startIso, endIso), now);
	}
	const time = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
	return `${formatSpan(new Date(start), new Date(end), now, time)} UTC`;
}
