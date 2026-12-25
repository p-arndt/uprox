/** How the usage chart draws its series, addressed by `?chart=`. */
import { m } from '#lib/paraglide/messages.js';
export const CHART_TYPES = ['bars', 'area', 'lines'] as const;

export type ChartType = (typeof CHART_TYPES)[number];

export const DEFAULT_CHART_TYPE: ChartType = 'bars';

export function chartTypeLabel(value: ChartType): string {
	switch (value) {
		case 'bars':
			return m.usage_chart_bars();
		case 'area':
			return m.usage_chart_area();
		case 'lines':
			return m.usage_chart_lines();
	}
}

export function normalizeChartType(value: string | null | undefined): ChartType {
	return CHART_TYPES.find((t) => t === value) ?? DEFAULT_CHART_TYPE;
}
