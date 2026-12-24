/** The tabs below the chart, addressed by `?view=`. */
export const USAGE_VIEWS = [
	{ key: 'breakdown', label: 'Breakdown' },
	{ key: 'peaks', label: 'Peak hours' },
	{ key: 'speed', label: 'Speed and errors' },
	{ key: 'changes', label: 'Changes' },
	{ key: 'composition', label: 'Composition' },
	{ key: 'efficiency', label: 'Model efficiency' },
	{ key: 'types', label: 'Token types' }
] as const;

export type UsageViewKey = (typeof USAGE_VIEWS)[number]['key'];

export const DEFAULT_USAGE_VIEW: UsageViewKey = 'breakdown';

export function normalizeUsageView(value: string | null | undefined): UsageViewKey {
	return USAGE_VIEWS.find((v) => v.key === value)?.key ?? DEFAULT_USAGE_VIEW;
}
