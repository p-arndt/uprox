/** From a usage row to the requests behind it. */
import { requestFilterParams, type RequestFilter, type RequestRange } from '#lib/request-view.ts';
import { NULL_VALUE, OTHERS_KEY, type UsageDimension, type UsageFilter } from './group';

const STATUS: Record<string, RequestFilter['status']> = {
	ok: 'ok',
	deny: 'denied',
	error: 'error'
};

/** The filter for one value; null when the request log cannot narrow to it. */
function filterFor(dim: UsageDimension, value: string): RequestFilter | null {
	if (value === NULL_VALUE || value === OTHERS_KEY) return null;
	switch (dim) {
		case 'team':
			return { teamId: value };
		case 'project':
			return { projectId: value };
		case 'token':
			return { tokenId: value };
		case 'connection':
			return { connectionId: value };
		case 'environment':
			return { environment: value };
		case 'status':
			return STATUS[value] ? { status: STATUS[value] } : null;
		// the log has no field for these, but its search covers both
		case 'model':
		case 'provider':
			return { q: value };
		default:
			return null;
	}
}

/** The smallest range of the log that covers a window which ends now. */
function rangeFor(range: string, now: Date): RequestRange | undefined {
	switch (range) {
		case 'today':
		case 'last-24h':
			return '24h';
		case '7d':
			return '7d';
		case '30d':
			return '30d';
		case 'this-month':
			// on the 31st the month is longer than 30 days
			return now.getUTCDate() <= 30 ? '30d' : undefined;
		default:
			return undefined;
	}
}

/**
 * The query of the requests page for a row, with the filters that are already set where the
 * log knows them. Null when the row itself has no matching filter.
 */
export function requestsQuery(
	row: { dim: UsageDimension; value: string },
	context: { range: string; filters: readonly UsageFilter[]; scope: RequestFilter },
	now = new Date()
): string | null {
	const own = filterFor(row.dim, row.value);
	if (!own) return null;
	const active = context.filters
		.filter((f) => f.values.length === 1)
		.map((f) => filterFor(f.dim, f.values[0] ?? NULL_VALUE));
	const filter = Object.assign(
		{ range: rangeFor(context.range, now) },
		...active,
		context.scope,
		own
	);
	return requestFilterParams(filter).toString();
}
