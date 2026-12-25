/** The tabs below the chart, addressed by `?view=`. */
import { m } from '#lib/paraglide/messages.js';
export const USAGE_VIEWS = [
	{ key: 'breakdown', label: () => m.usage_view_breakdown() },
	{ key: 'peaks', label: () => m.usage_view_peaks() },
	{ key: 'speed', label: () => m.usage_view_speed() },
	{ key: 'changes', label: () => m.usage_view_changes() },
	{ key: 'composition', label: () => m.usage_view_composition() },
	{ key: 'efficiency', label: () => m.usage_view_efficiency() },
	{ key: 'types', label: () => m.usage_view_types() }
] as const;

export type UsageViewKey = (typeof USAGE_VIEWS)[number]['key'];

export const DEFAULT_USAGE_VIEW: UsageViewKey = 'breakdown';

export function normalizeUsageView(value: string | null | undefined): UsageViewKey {
	return USAGE_VIEWS.find((v) => v.key === value)?.key ?? DEFAULT_USAGE_VIEW;
}
