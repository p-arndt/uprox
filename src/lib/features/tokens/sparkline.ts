/**
 * Bar heights for a tiny request sparkline. Bars are scaled to the busiest day, so
 * a quiet token still shows its shape, and an all-zero series is a flat baseline.
 */
export function sparklineBars(values: number[], height: number): number[] {
	const peak = Math.max(0, ...values);
	return values.map((v) => (peak === 0 ? 0 : Math.max(v > 0 ? 1 : 0, (v / peak) * height)));
}
