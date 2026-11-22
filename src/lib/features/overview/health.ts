import type { RecentRequest } from '#lib/features/overview/types.ts';

/**
 * Share of upstream-bound requests that succeeded. Template denials never reached
 * the upstream, so they leave the denominator rather than counting as failures.
 * Null when there was no request that could succeed or fail.
 */
export function successRate(totals: {
	requests: number;
	denied: number;
	errors: number;
}): number | null {
	const attempted = totals.requests - totals.denied;
	if (attempted <= 0) return null;
	return (attempted - totals.errors) / attempted;
}

/** The audit status of a gateway row, folded into what the overview shows. */
export function requestStatus(auditStatus: string): RecentRequest['status'] {
	if (auditStatus === 'deny') return 'denied';
	if (auditStatus === 'error') return 'error';
	return 'ok';
}
