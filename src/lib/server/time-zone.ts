/** The reader's time zone, which the browser leaves in a cookie. */
import type { Cookies } from '@sveltejs/kit';
import { TIME_ZONE_COOKIE } from '#lib/features/usage/rhythm.ts';

/**
 * Names only. An offset such as "+02:00" means the opposite to Postgres, which reads it the
 * POSIX way.
 */
const NAME = /^[A-Za-z][\w+\-/]{0,63}$/;

export function parseTimeZone(raw: string | undefined): string {
	if (!raw || !NAME.test(raw)) return 'UTC';
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: raw });
		return raw;
	} catch {
		return 'UTC';
	}
}

export const readTimeZone = (cookies: Cookies): string =>
	parseTimeZone(cookies.get(TIME_ZONE_COOKIE));
