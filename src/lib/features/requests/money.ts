/**
 * A cost for a dense list: cents, and two significant digits below one, because most
 * single requests cost less than a cent and would all read "$0.00".
 */
export function formatCost(value: number | string): string {
	const amount = Number(value);
	if (!Number.isFinite(amount)) return '$0.00';
	if (amount === 0 || Math.abs(amount) >= 0.01) {
		return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	}
	return `$${amount.toLocaleString('en-US', { maximumSignificantDigits: 2 })}`;
}
