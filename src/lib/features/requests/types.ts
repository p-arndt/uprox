import type { RequestRow } from '#lib/server/request-queries.ts';

/** A logged request as a page holds it: the date is a string when it came from the endpoint. */
export type RequestEntry = Omit<RequestRow, 'createdAt'> & { createdAt: Date | string };

export interface RequestPage {
	entries: RequestEntry[];
	nextCursor: string | null;
}
