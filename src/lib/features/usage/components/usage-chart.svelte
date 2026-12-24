<script lang="ts">
	import { OTHERS_COLOR, seriesColours } from '$lib/features/usage/colors';
	import { valueMatrix } from '$lib/features/usage/chart-math';
	import type { ChartType } from '$lib/features/usage/chart-type';
	import { valueLabel, type UsageDimension } from '$lib/features/usage/group';
	import type { UsageMetric } from '$lib/features/usage/metric';
	import type { SeriesBucket } from '$lib/features/usage/range';
	import type { GroupedSeries } from '$lib/features/usage/types';
	import TimeChart from './time-chart.svelte';

	let {
		label,
		buckets,
		series,
		unit,
		dim,
		metric,
		type,
		highlighted = null,
		hidden = [],
		active = $bindable(null)
	}: {
		/** what is drawn, e.g. "Spend per day by model" */
		label: string;
		buckets: string[];
		/** largest first; the index is the colour rank */
		series: GroupedSeries[];
		unit: SeriesBucket;
		dim: UsageDimension;
		metric: UsageMetric;
		type: ChartType;
		/** dims every other series */
		highlighted?: string | null;
		/** keys left out of the chart and the scale */
		hidden?: string[];
		/** the bucket pointed at */
		active?: number | null;
	} = $props();

	const values = $derived(valueMatrix(series, buckets.length, metric));
	const colours = $derived(seriesColours(dim, series));
	// A series keeps the rank of the full list: hiding one must not repaint the others.
	const drawn = $derived(
		series
			.map((s, rank) => ({
				key: s.key,
				label: valueLabel(dim, s.key, s.label),
				color: colours.get(s.key) ?? OTHERS_COLOR,
				values: values[rank] ?? []
			}))
			.filter((s) => !hidden.includes(s.key))
	);
</script>

<TimeChart
	{label}
	{buckets}
	series={drawn}
	{unit}
	figure={metric}
	{type}
	{highlighted}
	bind:active
	emptyText="No {metric === 'cost' ? 'spend' : metric} in this range."
/>
