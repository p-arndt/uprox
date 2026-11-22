/** Display rules for a request row, shared by the table, the cards and the drawer. */

export type StatusTone = 'ok' | 'warn' | 'bad' | 'neutral';

/**
 * Denials and errors are red whatever the HTTP code says; other 4xx are amber;
 * 2xx and allowed decisions are green.
 */
export function statusTone(row: { status: string; statusCode: number | null }): StatusTone {
	const code = row.statusCode ?? 0;
	if (row.status === 'deny' || row.status === 'error' || code >= 500) return 'bad';
	if (code >= 400) return 'warn';
	if (row.status === 'ok' || row.status === 'allow') return 'ok';
	return 'neutral';
}

export const TONE_DOT: Record<StatusTone, string> = {
	ok: 'bg-success',
	warn: 'bg-warning',
	bad: 'bg-destructive',
	neutral: 'bg-muted-foreground/50'
};

export const TONE_TEXT: Record<StatusTone, string> = {
	ok: 'text-success',
	warn: 'text-warning',
	bad: 'text-destructive',
	neutral: 'text-muted-foreground'
};

/**
 * The reason a gateway denial stored in `detail`, and the layer that produced it.
 * The stored text is a sentence, not a code, so the layer is read from its shape:
 * budgets name their scope first, token scope has fixed wording. Anything else is a
 * limit. Older rows say "is not allowed" for template or policy rules; templates no
 * longer limit requests, so those rows read as a neutral "Limit" too.
 */
export function parseDenial(detail: string | null): { reason: string; level: string } {
	const reason = detail ?? '';
	const budget = /^(\w+) (monthly|daily) budget exhausted/.exec(reason);
	if (budget) {
		const scope = budget[1] ?? '';
		return {
			reason,
			level: `${scope.charAt(0).toUpperCase()}${scope.slice(1)} budget`
		};
	}
	if (reason.startsWith('token is not scoped')) return { reason, level: 'Token scope' };
	return { reason, level: 'Limit' };
}

/** Compact token count: 233 stays exact, 1700 reads as "1.7K". */
export function tokenCount(n: number | null | undefined): string {
	return n == null
		? '—'
		: n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
}
