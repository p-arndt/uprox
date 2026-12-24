import type { UnpricedSummary } from '#lib/server/cost-backfill.ts';

export function requestCount(count: number): string {
	return `${count.toLocaleString('en-US')} ${count === 1 ? 'request' : 'requests'}`;
}

export const unpricedTotal = (summary: UnpricedSummary): number =>
	summary.priceable + summary.missing;
