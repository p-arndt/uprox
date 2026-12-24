/** How the usage chart draws its series, addressed by `?chart=`. */
export const CHART_TYPES = [
	{ value: 'bars', label: 'Bars' },
	{ value: 'area', label: 'Area' },
	{ value: 'lines', label: 'Lines' }
] as const;

export type ChartType = (typeof CHART_TYPES)[number]['value'];

export const DEFAULT_CHART_TYPE: ChartType = 'bars';

export function normalizeChartType(value: string | null | undefined): ChartType {
	return CHART_TYPES.find((t) => t.value === value)?.value ?? DEFAULT_CHART_TYPE;
}
