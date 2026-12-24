/** How a freshly read first page joins the rows already on screen. */
import type { RequestPage } from './types';

/** How many rows of `fresh` are not shown yet. */
export function countNew(shown: RequestPage, fresh: RequestPage): number {
	const known = new Set(shown.entries.map((e) => e.id));
	return fresh.entries.filter((e) => !known.has(e.id)).length;
}

const time = (value: Date | string) => new Date(value).getTime();

/**
 * Adds the new rows of `fresh`. When the two do not overlap, rows between them may be
 * missing, so the fresh page replaces the list. The gateway writes in batches, so a late row
 * can be older than the newest one shown: the result is sorted, not just prefixed.
 */
export function mergeFresh(shown: RequestPage, fresh: RequestPage): RequestPage {
	const known = new Set(shown.entries.map((e) => e.id));
	const added = fresh.entries.filter((e) => !known.has(e.id));
	if (added.length === 0) return shown;
	if (added.length === fresh.entries.length) return fresh;
	return {
		entries: [...added, ...shown.entries].sort((a, b) => time(b.createdAt) - time(a.createdAt)),
		nextCursor: shown.nextCursor
	};
}

/** Appends the next page; a row that slipped in from a live update is not repeated. */
export function appendPage(shown: RequestPage, next: RequestPage): RequestPage {
	const known = new Set(shown.entries.map((e) => e.id));
	return {
		entries: [...shown.entries, ...next.entries.filter((e) => !known.has(e.id))],
		nextCursor: next.nextCursor
	};
}
