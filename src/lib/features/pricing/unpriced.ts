import type { UnpricedSummary } from '#lib/server/cost-backfill.ts';

export const unpricedTotal = (summary: UnpricedSummary): number =>
	summary.priceable + summary.missing;
