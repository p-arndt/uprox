import { formatDateTime } from '#lib/format.ts';

/** Up to two initials from a display name, for the avatar disc. */
export function initials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	const first = parts[0]?.charAt(0) ?? '';
	if (!first) return '?';
	const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
	return (first + last).toUpperCase();
}

/**
 * Time relative to `now`, in both directions: "3d ago" for a join date and
 * "in 6d" for an invitation that still runs. Past 30 days it falls back to the
 * absolute date, where a relative count stops helping.
 */
export function relativeFromNow(value: Date | string, now: number = Date.now()): string {
	const d = typeof value === 'string' ? new Date(value) : value;
	const diff = d.getTime() - now;
	const sec = Math.abs(diff) / 1000;
	if (sec < 60) return 'just now';
	const span = (count: number, unit: string) =>
		diff < 0 ? `${count}${unit} ago` : `in ${count}${unit}`;
	const min = Math.round(sec / 60);
	if (min < 60) return span(min, 'm');
	const hr = Math.round(min / 60);
	if (hr < 24) return span(hr, 'h');
	const day = Math.round(hr / 24);
	if (day < 30) return span(day, 'd');
	return formatDateTime(d);
}
